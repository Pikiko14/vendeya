#!/usr/bin/env bash
# Endurecimiento inicial de un VPS Ubuntu 24.04 o Debian 12/13 para VendeYa. Ejecutar como root UNA vez:
#   SSH_PORT=2222 DEPLOY_USER=vendeya PUBKEY="ssh-ed25519 AAAA..." bash harden-vps.sh
# PUBKEY admite varias llaves, una por línea. Agrega SWAP_GB=4 para crear memoria swap (VPS pequeños).
set -euo pipefail

SSH_PORT="${SSH_PORT:-2222}"
DEPLOY_USER="${DEPLOY_USER:-vendeya}"
: "${PUBKEY:?Define PUBKEY con tu llave pública SSH}"

timedatectl set-timezone America/Bogota

# Swap opcional (construir las imágenes en un VPS de 4 GB necesita margen de memoria)
if [ -n "${SWAP_GB:-}" ] && ! swapon --show | grep -q /swapfile; then
  fallocate -l "${SWAP_GB}G" /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
fi
apt-get update && apt-get -y upgrade
apt-get install -y ca-certificates curl gnupg ufw fail2ban unattended-upgrades restic age jq

# Usuario no root con llave SSH
id "$DEPLOY_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$DEPLOY_USER"
install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
echo "$PUBKEY" > "/home/$DEPLOY_USER/.ssh/authorized_keys"
chmod 600 "/home/$DEPLOY_USER/.ssh/authorized_keys" && chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"

# SSH: solo llave, sin root, puerto cambiado
cat > /etc/ssh/sshd_config.d/99-vendeya.conf <<EOF
Port ${SSH_PORT}
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 20
AllowUsers ${DEPLOY_USER}
X11Forwarding no
EOF
systemctl restart ssh

# Firewall: solo SSH, HTTP y HTTPS (Docker no expone otros puertos en docker-compose.prod.yml)
ufw default deny incoming
ufw default allow outgoing
ufw allow "${SSH_PORT}/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# fail2ban para SSH
cat > /etc/fail2ban/jail.d/sshd.local <<EOF
[sshd]
enabled = true
port = ${SSH_PORT}
# Debian 12+ no escribe /var/log/auth.log: se leen los registros de journald.
backend = systemd
maxretry = 5
bantime = 1h
findtime = 10m
EOF
systemctl enable --now fail2ban

# Actualizaciones automáticas de seguridad
dpkg-reconfigure -f noninteractive unattended-upgrades

# Docker Engine + compose plugin (repositorio oficial)
install -m 0755 -d /etc/apt/keyrings
# Ubuntu o Debian: el repositorio de Docker depende de la distribución.
DISTRO="$(. /etc/os-release && echo "$ID")"
case "$DISTRO" in ubuntu|debian) ;; *) echo "Distribución no soportada: $DISTRO"; exit 1 ;; esac
curl -fsSL "https://download.docker.com/linux/${DISTRO}/gpg" -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/${DISTRO} $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
apt-get update && apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
usermod -aG docker "$DEPLOY_USER"
cat > /etc/docker/daemon.json <<EOF
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" }, "no-new-privileges": true, "live-restore": true }
EOF
systemctl restart docker

# Kernel: endurecimiento de red básico
cat > /etc/sysctl.d/99-vendeya.conf <<EOF
net.ipv4.tcp_syncookies = 1
net.ipv4.conf.all.rp_filter = 1
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.icmp_echo_ignore_broadcasts = 1
EOF
sysctl --system >/dev/null

echo "✔ VPS endurecido. Conéctate con: ssh -p ${SSH_PORT} ${DEPLOY_USER}@<IP>"
