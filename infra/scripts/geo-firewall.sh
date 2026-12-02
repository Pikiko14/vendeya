#!/usr/bin/env bash
# Firewall geográfico: solo IPs de Colombia (más una lista de excepciones) pueden entrar a SSH y a HTTPS.
# Ejecutar como root:
#   ALLOW_EXTRA="38.9.221.92" bash infra/scripts/geo-firewall.sh install    # instala, aplica y programa
#   bash infra/scripts/geo-firewall.sh apply                                 # recarga listas y reglas
#   bash infra/scripts/geo-firewall.sh disable                               # quita las reglas (emergencia)
#
# Qué se filtra (IPv4 e IPv6):
#   - SSH (SSH_PORT, 2222 por defecto): Colombia + ALLOW_EXTRA.
#   - HTTPS 443 (TCP y UDP/HTTP3): Colombia + Meta (webhooks de WhatsApp Cloud API) + Cloudflare (proxy) + ALLOW_EXTRA.
# Qué NO se filtra, a propósito:
#   - Puerto 80: Let's Encrypt valida los certificados desde servidores en varios países (desafío HTTP-01).
#     Caddy solo redirige a HTTPS y responde el desafío ACME en ese puerto.
#   - Tráfico saliente (Meta, Anthropic, Resend, Turnstile, pasarelas).
# Fuentes: LACNIC (asignaciones oficiales de Colombia) y el AS32934 de Meta (registro RADb).
# Docker publica 80/443 por la cadena FORWARD, que ufw no controla: por eso las reglas web van en DOCKER-USER.
set -euo pipefail

SSH_PORT="${SSH_PORT:-2222}"
STATE_DIR=/etc/geo-firewall
STATUS_FILE=/var/lib/geo-firewall/status
WAN_IF="${WAN_IF:-$(ip -4 route show default | awk '{print $5; exit}')}"
LACNIC_URL="https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-latest"

need_root() { [ "$(id -u)" = 0 ] || { echo "Ejecuta como root"; exit 1; }; }

install_deps() {
  command -v ipset >/dev/null && command -v whois >/dev/null && command -v iptables >/dev/null && return
  DEBIAN_FRONTEND=noninteractive apt-get install -y ipset whois iptables curl >/dev/null
}

valid_ip() { [[ "$1" =~ ^[0-9a-fA-F:.]+(/[0-9]{1,3})?$ ]]; }

# Descarga las listas a archivos temporales; si algo falla, no toca las reglas vigentes.
fetch_lists() {
  local tmp="$1"
  curl -fsSL --max-time 120 "$LACNIC_URL" -o "$tmp/lacnic"
  # IPv4: inicio y cantidad de direcciones → rango inicio-fin (ipset hash:net lo convierte a CIDR).
  awk -F'|' '$2=="CO" && $3=="ipv4" && ($7=="allocated" || $7=="assigned") {
      split($4,o,"."); s=((o[1]*256+o[2])*256+o[3])*256+o[4]; e=s+$5-1;
      printf "%d.%d.%d.%d-%d.%d.%d.%d\n", int(s/16777216)%256, int(s/65536)%256, int(s/256)%256, s%256,
                                       int(e/16777216)%256, int(e/65536)%256, int(e/256)%256, e%256 }' \
    "$tmp/lacnic" > "$tmp/co4"
  awk -F'|' '$2=="CO" && $3=="ipv6" && ($7=="allocated" || $7=="assigned") {print $4"/"$5}' "$tmp/lacnic" > "$tmp/co6"
  # Meta (WhatsApp Cloud API envía los webhooks desde sus redes).
  whois -h whois.radb.net -- '-i origin AS32934' > "$tmp/meta" || true
  awk '/^route:/{print $2}' "$tmp/meta" | sort -u > "$tmp/meta4"
  awk '/^route6:/{print $2}' "$tmp/meta" | sort -u > "$tmp/meta6"
  # Cloudflare (proxy delante del sitio): sus redes entregan el tráfico web; el filtro por país se hace
  # en el WAF de Cloudflare. Si la descarga falla, se usa la última lista guardada.
  if curl -fsSL --max-time 30 https://www.cloudflare.com/ips-v4 -o "$tmp/cf4" && curl -fsSL --max-time 30 https://www.cloudflare.com/ips-v6 -o "$tmp/cf6"; then
    install -d -m 755 "$STATE_DIR"; cp "$tmp/cf4" "$STATE_DIR/cloudflare4.txt"; cp "$tmp/cf6" "$STATE_DIR/cloudflare6.txt"
  else
    cp "$STATE_DIR/cloudflare4.txt" "$tmp/cf4" 2>/dev/null || : > "$tmp/cf4"
    cp "$STATE_DIR/cloudflare6.txt" "$tmp/cf6" 2>/dev/null || : > "$tmp/cf6"
  fi
  [ "$(wc -l < "$tmp/co4")" -gt 100 ] || { echo "✖ Lista de Colombia (IPv4) sospechosamente corta; no se aplica nada"; exit 1; }
  [ "$(wc -l < "$tmp/co6")" -gt 10 ] || { echo "✖ Lista de Colombia (IPv6) sospechosamente corta; no se aplica nada"; exit 1; }
}

load_set() { # nombre familia archivo...
  local name="$1" fam="$2"; shift 2
  ipset create "${name}_new" hash:net family "$fam" maxelem 262144 -exist
  ipset flush "${name}_new"
  cat "$@" 2>/dev/null | while read -r net; do
    [ -n "$net" ] && { ipset add "${name}_new" "$net" -exist 2>/dev/null || echo "  (omitida: $net)"; }
  done
  ipset create "$name" hash:net family "$fam" maxelem 262144 -exist
  ipset swap "${name}_new" "$name"
  ipset destroy "${name}_new"
}

extra_file() { # familia
  local f="$STATE_DIR/allow-extra.txt"
  [ -f "$f" ] || return 0
  if [ "$1" = inet6 ]; then grep ':' "$f" || true; else grep -v ':' "$f" || true; fi
}

apply_rules() {
  local tmp; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' RETURN
  fetch_lists "$tmp"
  extra_file inet > "$tmp/extra4"; extra_file inet6 > "$tmp/extra6"

  load_set geo_ssh4 inet  "$tmp/co4" "$tmp/extra4"
  load_set geo_ssh6 inet6 "$tmp/co6" "$tmp/extra6"
  load_set geo_web4 inet  "$tmp/co4" "$tmp/meta4" "$tmp/cf4" "$tmp/extra4"
  load_set geo_web6 inet6 "$tmp/co6" "$tmp/meta6" "$tmp/cf6" "$tmp/extra6"

  # Cadenas propias (idempotente): se vacían y se rellenan, y se enganchan una sola vez.
  for ipt in iptables ip6tables; do
    local v=4; [ "$ipt" = ip6tables ] && v=6
    $ipt -N GEO_INPUT 2>/dev/null || $ipt -F GEO_INPUT
    $ipt -C INPUT -j GEO_INPUT 2>/dev/null || $ipt -I INPUT 1 -j GEO_INPUT
    $ipt -A GEO_INPUT -i lo -j RETURN
    $ipt -A GEO_INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
    $ipt -A GEO_INPUT -p tcp --dport "$SSH_PORT" -m set ! --match-set "geo_ssh$v" src -j DROP
    # HTTPS que llega al host (IPv6 lo atiende docker-proxy por INPUT).
    $ipt -A GEO_INPUT -p tcp --dport 443 -m set ! --match-set "geo_web$v" src -j DROP
    $ipt -A GEO_INPUT -p udp --dport 443 -m set ! --match-set "geo_web$v" src -j DROP
  done
  # HTTPS IPv4 publicado por Docker (DNAT → FORWARD → DOCKER-USER). Solo conexiones entrantes.
  iptables -N DOCKER-USER 2>/dev/null || true
  iptables -N GEO_DOCKER 2>/dev/null || iptables -F GEO_DOCKER
  iptables -C DOCKER-USER -j GEO_DOCKER 2>/dev/null || iptables -I DOCKER-USER 1 -j GEO_DOCKER
  iptables -A GEO_DOCKER -i "$WAN_IF" -p tcp -m conntrack --ctdir ORIGINAL --ctorigdstport 443 -m set ! --match-set geo_web4 src -j DROP
  iptables -A GEO_DOCKER -i "$WAN_IF" -p udp -m conntrack --ctdir ORIGINAL --ctorigdstport 443 -m set ! --match-set geo_web4 src -j DROP

  mkdir -p "$(dirname "$STATUS_FILE")"
  {
    echo "actualizado=$(date -Iseconds)"
    echo "colombia_ipv4_rangos=$(wc -l < "$tmp/co4")"
    echo "colombia_ipv6_redes=$(wc -l < "$tmp/co6")"
    echo "meta_redes=$(( $(wc -l < "$tmp/meta4") + $(wc -l < "$tmp/meta6") ))"
    echo "cloudflare_redes=$(( $(wc -l < "$tmp/cf4") + $(wc -l < "$tmp/cf6") ))"
    echo "excepciones=$(( $(wc -l < "$tmp/extra4") + $(wc -l < "$tmp/extra6") ))"
    echo "ssh_puerto=$SSH_PORT interfaz=$WAN_IF"
  } > "$STATUS_FILE"
  chmod 644 "$STATUS_FILE"
  cat "$STATUS_FILE"
}

disable_rules() {
  for ipt in iptables ip6tables; do
    $ipt -D INPUT -j GEO_INPUT 2>/dev/null || true
    $ipt -F GEO_INPUT 2>/dev/null || true; $ipt -X GEO_INPUT 2>/dev/null || true
  done
  iptables -D DOCKER-USER -j GEO_DOCKER 2>/dev/null || true
  iptables -F GEO_DOCKER 2>/dev/null || true; iptables -X GEO_DOCKER 2>/dev/null || true
  echo "desactivado=$(date -Iseconds)" > "$STATUS_FILE" 2>/dev/null || true
  echo "✔ Firewall geográfico desactivado"
}

install_service() {
  install -d -m 755 "$STATE_DIR"
  install -m 755 "$0" /usr/local/sbin/geo-firewall
  touch "$STATE_DIR/allow-extra.txt"
  for ip in ${ALLOW_EXTRA:-}; do
    valid_ip "$ip" || { echo "IP inválida en ALLOW_EXTRA: $ip"; exit 1; }
    grep -qxF "$ip" "$STATE_DIR/allow-extra.txt" || echo "$ip" >> "$STATE_DIR/allow-extra.txt"
  done
  cat > /etc/systemd/system/geo-firewall.service <<EOF
[Unit]
Description=Firewall geografico (solo Colombia) para SSH y HTTPS
After=network-online.target docker.service ufw.service
Wants=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/geo-firewall apply
Environment=SSH_PORT=${SSH_PORT}
EOF
  cat > /etc/systemd/system/geo-firewall.timer <<EOF
[Unit]
Description=Actualiza las listas del firewall geografico cada semana y lo reaplica al arrancar
[Timer]
OnBootSec=2min
OnCalendar=Sun 04:15
Persistent=true
[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now geo-firewall.timer >/dev/null
}

need_root
case "${1:-apply}" in
  install) install_deps; install_service; apply_rules; echo "✔ Firewall geográfico activo (se actualiza cada domingo y al reiniciar)";;
  apply)   install_deps; apply_rules;;
  disable) disable_rules;;
  *) echo "Uso: $0 install|apply|disable"; exit 1;;
esac
