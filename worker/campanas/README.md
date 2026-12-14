# Trabajador de campañas (Autónomo)

Proceso que corre 24 h en el servidor (Hetzner) y hace el trabajo de la pestaña **Campañas**:

- **Envía la cola** de cada campaña: Gate de 10 (se para a esperar tu revisión), pausa aleatoria de 12-18 s,
  tope por hora (máx. 500, ajustable por campaña), horario laboral de Madrid, nunca a bajas ni a quien ya recibió un envío real.
- **Lee el buzón** cada 10 min (solo lectura): guarda las respuestas de contactos de la campaña, registra las bajas
  («BAJA» o detectadas por la IA con remitente verificado) y aprende de tus contestaciones a mano (anonimizadas).
  Única excepción: los avisos de rebote del servidor («Mail Delivery System», remitente mailer-daemon/postmaster) se
  **mueven a la Papelera** (o a la carpeta «Rebotes», que se crea sola si el buzón IMAP no tiene Papelera, como en IONOS)
  una vez guardados en la app: recuperables desde el webmail, nunca borrado definitivo.
  Se desactiva con `BORRAR_REBOTES=false`. Un correo de una persona jamás se mueve.
- **Propone respuestas** con Gemini cuando las pides en la app y **envía las que apruebas** (8:30-21:00, máx. 20/h).
- **Limpia nombres** de contactos marcados «Limpiar con IA».

## Seguridad

- Entra con la clave pública (anon) + un token propio (se guarda solo su huella SHA-256). Únicamente puede llamar a
  las funciones `camp_*`; no ve ni toca nada fiscal.
- Doble cerrojo para envío real: campaña en modo «real» **y** `LIVE_SEND=true`.
- Al arrancar pausa todas las campañas (se reanudan desde la app) y marca «incierto» cualquier envío cortado a
  mitad: **nunca se reenvía solo**.
- Los registros enmascaran los correos (`la***@dominio.es`) y nunca muestran contraseñas.

## Instalación (resumen; se hace solo con el OK de David)

```bash
sudo useradd --system --home /opt/autonomo campanas
# copiar conservando la estructura del repo: /opt/autonomo/worker/campanas/ y /opt/autonomo/src/lib/campanas/plantilla.ts
sudo chown -R campanas: /opt/autonomo
cd /opt/autonomo/worker/campanas && npm ci --omit=dev
cp .env.example .env && chmod 600 .env   # rellenar
sudo cp autonomo-campanas.service /etc/systemd/system/ && sudo systemctl enable --now autonomo-campanas
journalctl -u autonomo-campanas -f
```

`legacy/` son los módulos de «Decenal Envíos» (SMTP, IMAP y Gemini) copiados sin cambios.
