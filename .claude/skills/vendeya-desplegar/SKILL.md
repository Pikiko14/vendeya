---
name: vendeya-desplegar
description: Sube VendeYa a GitHub y la despliega en el VPS de producción (vendeloya.tech) de forma segura — revisa el commit (secretos, migraciones destructivas, cambios de configuración), hace push, copia el código con git archive, ejecuta deploy.sh (backup, migraciones, reinicio por servicio) y verifica salud y migraciones. Úsalo solo cuando el usuario pida subir o desplegar.
---

# Desplegar VendeYa

Producción: un VPS Debian con Docker. Usuario `vendeya`, SSH solo con llave en el puerto **2222**, código en
`~/vendeya` (sin git: se copia con `git archive`), `.env` con permisos 600 que NUNCA se toca salvo que el usuario
lo pida. Pide al usuario el host si no lo tienes (variable `VPS_HOST`). La llave de despliegue está en la
máquina del usuario (`~/.ssh/vendeya_vps`). Nunca uses contraseñas.

```bash
S="ssh -o BatchMode=yes -o ServerAliveInterval=30 -p 2222 -i $HOME/.ssh/vendeya_vps vendeya@$VPS_HOST"
```

## 1. Revisar antes de subir
Desde `C:\trabajo\marcos\vendeya` (o la raíz del repo):
```bash
git status --short                       # trabajo sin commitear de otra sesión NO se despliega
git log --oneline origin/main..main       # qué va a salir
git ls-tree -r --name-only HEAD | grep -iE '(^|/)\.env($|\.)|id_ed|\.pem$|\.key$|\.p12$|\.pfx$'   # solo deben salir .env.example
for f in $(git diff --name-only origin/main..main | grep migration.sql); do grep -inE "drop |rename |delete from|truncate" "$f" && echo "REVISAR $f"; done
git diff --name-only origin/main..main | grep -E "docker-compose|env\.ts|Caddyfile|package\.json"
```
- Si una migración borra o renombra algo, léela: aceptable solo si reemplaza índices o restricciones por otras
  equivalentes o más amplias y no hay datos que perder (puedes contar filas en producción, ver abajo). Si no
  estás seguro, detente y pregunta.
- Si cambian variables de entorno o compose, asegúrate de que el `.env` del VPS tenga lo necesario.

## 2. Subir a GitHub
```bash
git push origin main            # o un commit concreto: git push origin <sha>:main
```

## 3. Copiar y desplegar (tarda 10–25 min con 1 vCPU; córrelo en segundo plano)
```bash
REV=$(git rev-parse --short HEAD)
git archive --format=tar "$REV" | $S "tar -x -C ~/vendeya && echo $REV > ~/vendeya/REVISION"
$S 'cd ~/vendeya && bash infra/scripts/deploy.sh 2>&1 | tee ~/deploy.log | grep -E "▶|✔|✖|rror|failed|aborta" | grep -v "Generated Prisma"; echo "EXIT=${PIPESTATUS[0]}"'
```
`deploy.sh` construye imágenes, hace backup cifrado (restic), aplica `prisma migrate deploy`, reinicia servicio
por servicio esperando el healthcheck y limpia imágenes y caché viejas.

Para reiniciar un servicio (por ejemplo tras cambiar el `.env`) exporta la versión, o compose usará la imagen
`latest`: `cd ~/vendeya && export TAG=$(cat REVISION) && docker compose -f docker-compose.prod.yml --env-file .env up -d --no-deps --force-recreate api worker`.
El despliegue largo conviene lanzarlo desacoplado de la sesión SSH (si se corta la conexión, sigue):
`nohup setsid bash -c "bash infra/scripts/deploy.sh > ~/deploy.log 2>&1; echo EXIT=\$? > ~/deploy.done" &` y esperar `~/deploy.done`.

Para cambios solo de Caddy o del catálogo puedes reconstruir un servicio:
`docker compose -f docker-compose.prod.yml --env-file .env build caddy && ... up -d --no-deps caddy`
(valida antes el Caddyfile con `caddy validate`).

## 4. Verificar
```bash
$S 'cd ~/vendeya && P=$(grep "^POSTGRES_PASSWORD=" .env | cut -d= -f2-) && docker exec -e PGPASSWORD="$P" vendeya-postgres-1 psql -U postgres -d vendeya -tAc "select migration_name from _prisma_migrations order by finished_at desc nulls last limit 3"'
curl -s -o /dev/null -w "%{http_code}\n" https://app.vendeloya.tech/api/health
curl -s -o /dev/null -w "%{http_code}\n" https://vendeloya.tech/
```
Para consultas SQL más largas, escribe el SQL en un archivo local y pásalo por stdin a `psql -f -` (evita
problemas de comillas). Solo lectura salvo que el usuario pida otra cosa.

## 5. Informar
Dile al usuario: versión desplegada, migraciones aplicadas, salud, qué debe recargar (Ctrl+F5) y si hay pasos
manuales (por ejemplo activar una función nueva en Plataforma → Planes, porque los planes existentes no se
actualizan solos).
