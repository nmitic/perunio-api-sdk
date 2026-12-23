// Lo corre `npm version` (script "version"): tras subir la versión y antes del commit,
// renombra «## Sin publicar» de CHANGELOG.md a «## X.Y.Z» y lo agrega al commit de la versión.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const version = process.env.npm_package_version;
if (!version) {
  console.error("fechar-cambios: falta npm_package_version; córrelo desde `npm version`.");
  process.exit(1);
}

const ruta = new URL("../CHANGELOG.md", import.meta.url);
const texto = readFileSync(ruta, "utf8");
const encabezado = /^## Sin publicar[ \t]*$/m;

if (!encabezado.test(texto)) {
  console.warn(`fechar-cambios: CHANGELOG.md no tiene «## Sin publicar»; ${version} sale sin entrada.`);
  process.exit(0);
}

writeFileSync(ruta, texto.replace(encabezado, `## ${version}`));
execFileSync("git", ["add", "CHANGELOG.md"], { stdio: "inherit" });
console.log(`fechar-cambios: «## Sin publicar» → «## ${version}» en CHANGELOG.md.`);
