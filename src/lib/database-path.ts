import fs from "fs";
import os from "os";
import path from "path";

const DATABASE_FILENAME = "foleyard.sqlite";
const LEGACY_DATABASE_FILENAMES = ["soundslop.sqlite"];
const DESKTOP_APP_NAME = "Foleyard";
const LEGACY_DESKTOP_APP_NAMES = ["SoundSlop"];
const DESKTOP_ENV_KEYS = ["FOLEYARD_DESKTOP", "SOUNDSLOP_DESKTOP"];
// An explicit path wins over both web and desktop resolution. Tests set it
// so a run can never read or write the checkout's `foleyard.sqlite`; any
// caller that needs an isolated database gets the same guarantee.
const DATABASE_PATH_ENV_KEY = "FOLEYARD_DATABASE_PATH";

export function isDesktopDatabaseMode() {
  return DESKTOP_ENV_KEYS.some((key) => process.env[key] === "1");
}

function getExplicitDatabasePath() {
  const configured = process.env[DATABASE_PATH_ENV_KEY];
  return configured ? path.resolve(configured) : null;
}

function getProjectDatabasePath() {
  return path.join(process.cwd(), DATABASE_FILENAME);
}

function getLegacyProjectDatabasePaths() {
  return [path.join(process.cwd(), "soundslop.sqlite")];
}

export function getDesktopUserDataDir() {
  const appDataDir = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appDataDir, DESKTOP_APP_NAME);
}

function getLegacyDesktopUserDataDirs() {
  const appDataDir = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
  return LEGACY_DESKTOP_APP_NAMES.map((name) => path.join(appDataDir, name));
}

export function getDatabasePath() {
  const explicit = getExplicitDatabasePath();
  if (explicit) {
    return explicit;
  }

  if (isDesktopDatabaseMode()) {
    return path.join(getDesktopUserDataDir(), DATABASE_FILENAME);
  }

  return getProjectDatabasePath();
}

export function ensureDesktopDatabaseInitialized(databasePath = getDatabasePath()) {
  const isDesktopMode = isDesktopDatabaseMode();
  const explicit = getExplicitDatabasePath() === path.resolve(databasePath);

  if (isDesktopMode || explicit) {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  if (fs.existsSync(databasePath)) {
    return;
  }

  // An explicit path is an isolated database (tests, fixtures): it is never
  // seeded from the checkout or the developer's desktop library.
  if (explicit) {
    return;
  }

  const candidatePaths = isDesktopMode
    ? [
        getProjectDatabasePath(),
        ...getLegacyProjectDatabasePaths(),
        ...getLegacyDesktopUserDataDirs().flatMap((dir) => [
          path.join(dir, DATABASE_FILENAME),
          ...LEGACY_DATABASE_FILENAMES.map((filename) => path.join(dir, filename)),
        ]),
      ]
    : getLegacyProjectDatabasePaths();

  for (const candidatePath of candidatePaths) {
    if (candidatePath !== databasePath && fs.existsSync(candidatePath)) {
      fs.copyFileSync(candidatePath, databasePath);
      return;
    }
  }
}
