# Publicar una versión

Para quien mantiene el SDK. El paquete es `@perunio.dev/sdk` en npm.

## Una sola vez

1. **Organización en npm.** En npmjs.com, crea la organización `perunio.dev` (gratis para paquetes públicos) y activa la verificación en dos pasos en tu cuenta.
2. **Repositorio en GitHub.** Crea `nmitic/perunio-api-sdk` (vacío) y súbelo:
   ```bash
   git remote add origin git@github.com:nmitic/perunio-api-sdk.git
   git push -u origin main
   ```
3. **Primera versión, a mano** (npm necesita que el paquete exista antes de configurar la publicación desde CI):
   ```bash
   npm login
   npm publish --access public   # corre `npm run verificar` antes
   ```
4. **Publicación de confianza (Trusted Publishing).** En npmjs.com → `@perunio.dev/sdk` → Settings → Trusted Publisher → GitHub Actions: repositorio `nmitic/perunio-api-sdk`, workflow `publicar.yml`, con «publish directly» **sin marcar**: GitHub solo puede dejar la versión en espera (staged publishing) y nada sale sin tu aprobación con 2FA. No guarda ningún token, y cada versión lleva la procedencia (provenance) firmada.

## Cada versión

Igual que perunio-desktop: un comando, sin etiquetar a mano.

1. Si cambió la API: `npm run sincronizar:openapi` (copia la especificación desde `../perunio-backend`) y ajusta el código.
2. Ten todo en commit: `npm version` pide el árbol limpio. Los cambios se anotan en `CHANGELOG.md` bajo `## Sin publicar` a medida que se hacen; no hay que renombrar nada al publicar.
3. Publica:
   ```bash
   npm run release         # 0.3.0 → 0.3.1
   npm run release:minor   # 0.3.0 → 0.4.0
   npm run release:major   # 0.3.0 → 1.0.0
   ```
   Sube la versión en `package.json`, cambia `## Sin publicar` por `## X.Y.Z` en `CHANGELOG.md` (script `version`, `scripts/fechar-cambios.mjs`; si no hay esa sección, avisa y sigue), crea el commit y la etiqueta `vX.Y.Z` y hace push (`postversion`). La etiqueta dispara `.github/workflows/publicar.yml`, que comprueba que la etiqueta coincide con `package.json`, que la API de producción ya tiene todo lo que usa esta versión (`npm run comprobar:produccion`), verifica y la deja en espera en npm (`npm stage publish`). Una versión previa como `0.4.0-beta.1` sale con la etiqueta `next` de npm, no `latest`.

4. **Apruébala.** Cuando el job termina en verde, la versión está en espera: npmjs.com → `@perunio.dev/sdk` → Staged Packages → Approve, con tu 2FA (o `npm stage approve <id>`). Solo entonces sale.

Publica cuando la API que usa la versión ya esté en producción. Si no lo está, el job falla en «Su API ya está en producción» con la lista de lo que falta y no publica nada: despliega el backend y vuelve a correr el job (GitHub → Actions → Publicar → Re-run). La etiqueta no cambia.

Para una versión que ya está en `package.json` sin etiqueta: GitHub → Actions → Publicar → Run workflow publica la versión de `package.json` y sube su etiqueta.

### Comprobar que salió

```bash
npm view @perunio.dev/sdk versions dist-tags --json
```

`npm view` puede tardar unos minutos en mostrar una versión recién aprobada (caché de npm). Para verla al momento:

```bash
curl -s "https://registry.npmjs.org/@perunio.dev%2fsdk?t=$(date +%s)" | grep -o '"dist-tags":{[^}]*}'
```

Si la versión no aparece, mira primero si está en espera sin aprobar (Staged Packages), y si no, GitHub → Actions → Publicar. Si falla en `npm publish` con todo lo demás en verde, casi siempre es que falta el paso 4 de «Una sola vez» (Trusted Publisher): configúralo y vuelve a correr el job; la etiqueta no cambia.

## A mano (solo si CI no puede publicar)

Desde `perunio-api-sdk/`, en el commit de la versión, con el árbol limpio:

```bash
npm run comprobar:produccion   # su API debe estar ya en producción
npm login                      # abre el navegador; comprueba con `npm whoami`
npm publish --access public    # prepublishOnly corre `npm run verificar`
```

Esa versión no lleva procedencia firmada. Si no tiene etiqueta, súbela (`git tag vX.Y.Z && git push origin vX.Y.Z`): CI fallará en `npm publish` sin daño, porque npm no deja publicar dos veces la misma versión.

## Historial

- `0.0.0-stage` y `0.1.0`: a mano (antes de existir CI).
- `0.2.0`: el commit no llevaba etiqueta; la etiqueta `v0.2.0` se subió después y CI falló en `npm publish` porque faltaba el Trusted Publisher; se publicó a mano.
- `0.3.0`: la primera por CI con procedencia firmada. Ya estaba en `package.json` sin etiqueta, así que se lanzó con Run workflow; quedó en espera y se aprobó en npmjs.com.
- Desde ahí: `npm run release`, como perunio-desktop.

## Otros registros

- **JSR** (jsr.io), para quien usa Deno: opcional; se agrega con un `jsr.json` y `npx jsr publish`.
- **GitHub Packages**: no conviene. Instalar desde ahí pide autenticación incluso para paquetes públicos.
