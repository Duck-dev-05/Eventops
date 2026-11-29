import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const packageJson = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
const version = packageJson.version;
if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`package.json has an invalid app version: ${String(version)}`);
}

const tauriPath = resolve(root, "src-tauri/tauri.conf.json");
const cargoPath = resolve(root, "src-tauri/Cargo.toml");
const cargoLockPath = resolve(root, "src-tauri/Cargo.lock");
const npmLockPath = resolve(root, "package-lock.json");
const [tauriText, cargoText, cargoLockText, npmLockText] = await Promise.all([
  readFile(tauriPath, "utf8"),
  readFile(cargoPath, "utf8"),
  readFile(cargoLockPath, "utf8"),
  readFile(npmLockPath, "utf8"),
]);

const tauriConfig = JSON.parse(tauriText);
tauriConfig.version = version;
const npmLock = JSON.parse(npmLockText);
npmLock.version = version;
if (npmLock.packages?.[""]) npmLock.packages[""].version = version;

const packageHeader = /^\[package\]\s*$/m.exec(cargoText);
if (!packageHeader) throw new Error("Could not find [package] in src-tauri/Cargo.toml.");
const packageStart = packageHeader.index + packageHeader[0].length;
const nextCargoSection = /^\[/m.exec(cargoText.slice(packageStart));
const packageEnd = nextCargoSection ? packageStart + nextCargoSection.index : cargoText.length;
const cargoPackage = cargoText.slice(packageStart, packageEnd);
if (!/^\s*version\s*=\s*"[^"]+"/m.test(cargoPackage)) {
  throw new Error("Could not find the package version in src-tauri/Cargo.toml.");
}
const nextCargoText = cargoText.slice(0, packageStart)
  + cargoPackage.replace(/^(\s*version\s*=\s*)"[^"]+"/m, `$1"${version}"`)
  + cargoText.slice(packageEnd);

const packageHeaders = [...cargoLockText.matchAll(/^\[\[package\]\]\s*$/gm)];
let nextCargoLockText = cargoLockText;
let foundEventOps = false;
for (let index = 0; index < packageHeaders.length; index += 1) {
  const start = packageHeaders[index].index;
  const end = packageHeaders[index + 1]?.index ?? cargoLockText.length;
  const block = cargoLockText.slice(start, end);
  if (!/^name\s*=\s*"eventops"\s*$/m.test(block)) continue;
  if (!/^version\s*=\s*"[^"]+"/m.test(block)) {
    throw new Error("Could not find the EventOps package version in src-tauri/Cargo.lock.");
  }
  nextCargoLockText = cargoLockText.slice(0, start)
    + block.replace(/^(version\s*=\s*)"[^"]+"/m, `$1"${version}"`)
    + cargoLockText.slice(end);
  foundEventOps = true;
  break;
}
if (!foundEventOps) throw new Error("Could not find the eventops package in src-tauri/Cargo.lock.");

await Promise.all([
  writeFile(tauriPath, `${JSON.stringify(tauriConfig, null, 2)}\n`),
  writeFile(npmLockPath, `${JSON.stringify(npmLock, null, 2)}\n`),
  writeFile(cargoPath, nextCargoText),
  writeFile(cargoLockPath, nextCargoLockText),
]);
console.log(`Synced Tauri and Cargo app versions to ${version} from package.json.`);
