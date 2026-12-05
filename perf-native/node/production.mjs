import { createRequire } from "node:module";
var __create = Object.create;
var __getProtoOf = Object.getPrototypeOf;
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
function __accessProp(key) {
  return this[key];
}
var __toESMCache_node;
var __toESMCache_esm;
var __toESM = (mod, isNodeMode, target) => {
  var canCache = mod != null && typeof mod === "object";
  if (canCache) {
    var cache = isNodeMode ? __toESMCache_node ??= new WeakMap : __toESMCache_esm ??= new WeakMap;
    var cached = cache.get(mod);
    if (cached)
      return cached;
  }
  target = mod != null ? __create(__getProtoOf(mod)) : {};
  const to = isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target;
  for (let key of __getOwnPropNames(mod))
    if (!__hasOwnProp.call(to, key))
      __defProp(to, key, {
        get: __accessProp.bind(mod, key),
        enumerable: true
      });
  if (canCache)
    cache.set(mod, to);
  return to;
};
var __commonJS = (cb, mod) => () => (mod || cb((mod = { exports: {} }).exports, mod), mod.exports);
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// node_modules/.bun/ffmpeg-static@5.3.0/node_modules/ffmpeg-static/package.json
var require_package = __commonJS((exports, module) => {
  module.exports = {
    name: "ffmpeg-static",
    version: "5.3.0",
    description: "ffmpeg binaries for macOS, Linux and Windows",
    scripts: {
      install: "node install.js",
      prepublishOnly: "npm run install"
    },
    "ffmpeg-static": {
      "binary-path-env-var": "FFMPEG_BIN",
      "binary-release-tag-env-var": "FFMPEG_BINARY_RELEASE",
      "binary-release-tag": "b6.1.1",
      "binaries-url-env-var": "FFMPEG_BINARIES_URL",
      "executable-base-name": "ffmpeg"
    },
    repository: {
      type: "git",
      url: "https://github.com/eugeneware/ffmpeg-static"
    },
    keywords: [
      "ffmpeg",
      "static",
      "binary",
      "binaries",
      "mac",
      "linux",
      "windows"
    ],
    authors: [
      "Eugene Ware <eugene@noblesamurai.com>",
      "Jannis R <mail@jannisr.de>"
    ],
    contributors: [
      "Thefrank (https://github.com/Thefrank)",
      "Emil Sivervik <emil@sivervik.com>"
    ],
    license: "GPL-3.0-or-later",
    bugs: {
      url: "https://github.com/eugeneware/ffmpeg-static/issues"
    },
    engines: {
      node: ">=16"
    },
    dependencies: {
      "@derhuerst/http-basic": "^8.2.0",
      "env-paths": "^2.2.0",
      "https-proxy-agent": "^5.0.0",
      progress: "^2.0.3"
    },
    devDependencies: {
      "any-shell-escape": "^0.1.1"
    },
    main: "index.js",
    files: [
      "index.js",
      "install.js",
      "example.js",
      "types"
    ],
    types: "types/index.d.ts"
  };
});

// node_modules/.bun/ffmpeg-static@5.3.0/node_modules/ffmpeg-static/index.js
var require_ffmpeg_static = __commonJS((exports, module) => {
  var __dirname = "C:\\Users\\doddg\\.t3\\worktrees\\v2\\perf-native-discover-pe-2a253efac0bf5be2\\node_modules\\.bun\\ffmpeg-static@5.3.0\\node_modules\\ffmpeg-static";
  var pkg = require_package();
  var {
    "binary-path-env-var": BINARY_PATH_ENV_VAR,
    "executable-base-name": executableBaseName
  } = pkg[pkg.name];
  if (typeof BINARY_PATH_ENV_VAR !== "string") {
    throw new Error(`package.json: invalid/missing ${pkg.name}.binary-path-env-var entry`);
  }
  if (typeof executableBaseName !== "string") {
    throw new Error(`package.json: invalid/missing ${pkg.name}.executable-base-name entry`);
  }
  if (process.env[BINARY_PATH_ENV_VAR]) {
    module.exports = process.env[BINARY_PATH_ENV_VAR];
  } else {
    os = __require("os");
    path2 = __require("path");
    binaries = Object.assign(Object.create(null), {
      darwin: ["x64", "arm64"],
      freebsd: ["x64"],
      linux: ["x64", "ia32", "arm64", "arm"],
      win32: ["x64", "ia32"]
    });
    platform = process.env.npm_config_platform || os.platform();
    arch = process.env.npm_config_arch || os.arch();
    let binaryPath = path2.join(__dirname, executableBaseName + (platform === "win32" ? ".exe" : ""));
    if (!binaries[platform] || binaries[platform].indexOf(arch) === -1) {
      binaryPath = null;
    }
    module.exports = binaryPath;
  }
  var os;
  var path2;
  var binaries;
  var platform;
  var arch;
});

// src/lib/scanner/filesystem.ts
import fs from "fs/promises";
import path from "path";
// packages/yard-core/src/extensions-v2/version.ts
var SUPPORTED_V2_API_VERSIONS = [2];
// packages/yard-core/src/errors/yard-core-error.ts
class YardCoreError extends Error {
  code;
  constructor(message, code = "YARD_CORE_ERROR") {
    super(message);
    this.code = code;
    this.name = "YardCoreError";
  }
}

// packages/yard-core/src/extensions-v2/definition.ts
var KNOWN_V2_PERMISSIONS = [
  "library:read",
  "library:write",
  "files:read",
  "files:write",
  "files:copy",
  "files:rename",
  "files:delete",
  "collections:read",
  "collections:write",
  "tags:read",
  "tags:write",
  "favorites:read",
  "favorites:write",
  "desktop:reveal",
  "desktop:open",
  "drop:read",
  "drop:modify",
  "settings:read",
  "settings:write",
  "embeddings:read",
  "embeddings:write"
];
function isKnownV2Permission(value) {
  return typeof value === "string" && KNOWN_V2_PERMISSIONS.includes(value);
}
var KNOWN_V2_COMMAND_SCOPES = [
  "global",
  "selection",
  "folder",
  "file",
  "collection",
  "drop"
];
var KNOWN_V2_SCHEMA_KINDS = [
  "string",
  "number",
  "boolean",
  "enum",
  "string-array",
  "object",
  "none"
];
function checkV2SchemaShape(schema, path) {
  if (typeof schema !== "object" || schema === null) {
    return `${path} must be an object.`;
  }
  const kind = schema.kind;
  if (typeof kind !== "string" || !KNOWN_V2_SCHEMA_KINDS.includes(kind)) {
    return `${path} has unsupported schema kind ${JSON.stringify(kind)}. Supported kinds: ${KNOWN_V2_SCHEMA_KINDS.join(", ")}.`;
  }
  if (kind === "enum") {
    const values = schema.values;
    if (!Array.isArray(values) || values.length === 0) {
      return `${path} is an enum schema with no values; declare at least one allowed value.`;
    }
    if (values.some((value) => typeof value !== "string" || !value)) {
      return `${path} has an empty enum value; every value must be a non-empty string.`;
    }
    const def = schema.default;
    if (def !== undefined && !values.includes(def)) {
      return `${path} defaults to ${JSON.stringify(def)} which is not one of its values.`;
    }
  }
  if (kind === "object") {
    const properties = schema.properties;
    if (typeof properties !== "object" || properties === null || Array.isArray(properties)) {
      return `${path} is an object schema without a properties record.`;
    }
    for (const [name, nested] of Object.entries(properties)) {
      const nestedError = checkV2SchemaShape(nested, `${path}.${name}`);
      if (nestedError)
        return nestedError;
    }
    const required = schema.required;
    if (required !== undefined) {
      if (!Array.isArray(required) || required.some((name) => typeof name !== "string" || !(name in properties))) {
        return `${path} lists a required property that is not declared in properties.`;
      }
    }
  }
  if (kind === "string") {
    const pattern = schema.pattern;
    if (pattern !== undefined) {
      if (typeof pattern !== "string") {
        return `${path} has a non-string pattern.`;
      }
      try {
        new RegExp(pattern);
      } catch {
        return `${path} has a pattern that is not a valid regular expression.`;
      }
    }
  }
  return null;
}
function validateV2Value(schema, value, path = "input") {
  switch (schema.kind) {
    case "none":
      return value === null || value === undefined ? null : `${path} accepts no input; got ${typeof value}.`;
    case "string": {
      if (typeof value !== "string")
        return `${path} must be a string.`;
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        return `${path} must be at least ${schema.minLength} characters.`;
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        return `${path} must be at most ${schema.maxLength} characters.`;
      }
      if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
        return `${path} does not match the expected format.`;
      }
      return null;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return `${path} must be a finite number.`;
      }
      if (schema.integer === true && !Number.isInteger(value)) {
        return `${path} must be an integer.`;
      }
      if (schema.min !== undefined && value < schema.min) {
        return `${path} must be at least ${schema.min}.`;
      }
      if (schema.max !== undefined && value > schema.max) {
        return `${path} must be at most ${schema.max}.`;
      }
      return null;
    }
    case "boolean":
      return typeof value === "boolean" ? null : `${path} must be a boolean.`;
    case "enum":
      return typeof value === "string" && schema.values.includes(value) ? null : `${path} must be one of: ${schema.values.join(", ")}.`;
    case "string-array": {
      if (!Array.isArray(value))
        return `${path} must be an array of strings.`;
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        return `${path} needs at least ${schema.minItems} item(s).`;
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        return `${path} accepts at most ${schema.maxItems} item(s).`;
      }
      const badIndex = value.findIndex((item) => typeof item !== "string");
      return badIndex === -1 ? null : `${path}[${badIndex}] must be a string.`;
    }
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return `${path} must be an object.`;
      }
      const record = value;
      for (const name of schema.required ?? []) {
        if (record[name] === undefined) {
          return `${path} is missing required property "${name}".`;
        }
      }
      for (const [name, nested] of Object.entries(schema.properties)) {
        if (record[name] === undefined)
          continue;
        const nestedError = validateV2Value(nested, record[name], `${path}.${name}`);
        if (nestedError)
          return nestedError;
      }
      return null;
    }
  }
}
var KNOWN_V2_SETTING_TYPES = [
  "boolean",
  "string",
  "number",
  "enum",
  "path"
];
var KNOWN_V2_CONTRIBUTION_TYPES = [
  "command-palette",
  "file-context-menu",
  "folder-context-menu",
  "selection-actions",
  "toolbar",
  "sidebar",
  "settings",
  "drop-menu"
];
// packages/yard-core/src/extensions-v2/diagnostics.ts
class ExtensionV2RegistrationError extends YardCoreError {
  diagnostics;
  constructor(diagnostics) {
    super(diagnostics.map((diagnostic) => diagnostic.message).join(`
`), "EXTENSION_V2_REGISTRATION_FAILED");
    this.name = "ExtensionV2RegistrationError";
    this.diagnostics = [...diagnostics];
  }
}
// packages/yard-core/src/extensions-v2/catalog.ts
class ExtensionV2CatalogError extends YardCoreError {
  path;
  constructor(message, path) {
    super(message, "EXTENSION_V2_CATALOG_INVALID");
    this.path = path;
    this.name = "ExtensionV2CatalogError";
    this.path = path;
  }
}
function formatPath(path) {
  return path === "$" ? "catalog" : path.replace(/^\$\.?/, "");
}
function assertJsonSerializable(value, path = "$") {
  const fail = (reason, at) => {
    throw new ExtensionV2CatalogError(`Catalog value at ${formatPath(at)} is not serializable: ${reason}. Handlers and validators must stay out of definitions; keep functions in host-side code.`, formatPath(at));
  };
  if (typeof value === "function") {
    fail("a function value would be silently dropped by JSON", path);
  }
  if (typeof value === "symbol" || typeof value === "bigint") {
    fail(`a ${typeof value} value has no JSON representation`, path);
  }
  if (value === undefined) {
    fail("undefined has no JSON representation", path);
  }
  if (typeof value !== "object" || value === null) {
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertJsonSerializable(item, `${path}[${index}]`));
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    assertJsonSerializable(entry, path === "$" ? key : `${path}.${key}`);
  }
}
function withoutUndefined(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined)
      out[key] = value;
  }
  return out;
}
function toCatalogEntry(definition) {
  const entry = {
    id: definition.id,
    name: definition.name,
    version: definition.version,
    description: definition.description,
    permissions: [...definition.permissions],
    commands: definition.commands.map((command) => ({
      id: command.id,
      title: command.title,
      description: command.description,
      scope: command.scope,
      destructive: command.destructive ?? false,
      requiresSelection: command.requiresSelection ?? false,
      ...command.input !== undefined ? { input: command.input } : {},
      ...command.result !== undefined ? { result: command.result } : {},
      requiredCapabilities: command.requiredCapabilities ? [...command.requiredCapabilities] : [],
      docsId: command.docsId ?? "commands"
    })),
    settings: (definition.settings ?? []).map((setting) => withoutUndefined({
      ...setting,
      ...setting.options !== undefined ? { options: setting.options.map((option) => ({ ...option })) } : {}
    })),
    contributions: (definition.contributions ?? []).map((contribution) => withoutUndefined({ ...contribution })),
    docsRefs: (definition.docsRefs ?? []).map((docsRef) => ({ ...docsRef }))
  };
  assertJsonSerializable(entry, "$");
  return JSON.parse(JSON.stringify(entry));
}

// packages/yard-core/src/extensions-v2/registry.ts
var EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
var PACKAGE_VERSION_PATTERN = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
function blank(value) {
  return value === null || value === undefined || typeof value === "string" && !value.trim();
}
function padded(value) {
  return value.trim() !== value;
}

class Collector {
  diagnostics = [];
  add(code, message, extensionId, entryId) {
    this.diagnostics.push({ code, message, extensionId, entryId });
  }
  throwIfAny() {
    if (this.diagnostics.length > 0) {
      throw new ExtensionV2RegistrationError(this.diagnostics);
    }
  }
}
function checkRequiredString(collector, extensionId, field, value, entryId) {
  if (typeof value !== "string" || blank(value)) {
    collector.add("malformed-extension-field", `Extension ${JSON.stringify(extensionId ?? "?")} has an empty ${field}; provide a non-empty value.`, extensionId, entryId);
    return false;
  }
  if (padded(value)) {
    collector.add("malformed-extension-field", `Extension ${JSON.stringify(extensionId ?? "?")} field ${field} has surrounding whitespace; trim it to ${JSON.stringify(value.trim())}.`, extensionId, entryId);
    return false;
  }
  return true;
}
function defaultMatchesType(setting) {
  const { type, defaultValue } = setting;
  switch (type) {
    case "boolean":
      return typeof defaultValue === "boolean" ? null : `expects a boolean default but got ${typeof defaultValue}.`;
    case "string":
    case "path":
      return typeof defaultValue === "string" ? null : `expects a string default but got ${typeof defaultValue}.`;
    case "number":
      return typeof defaultValue === "number" && Number.isFinite(defaultValue) ? null : `expects a finite number default but got ${String(defaultValue)}.`;
    case "enum":
      return typeof defaultValue === "string" ? null : `expects a string default (one of its options) but got ${typeof defaultValue}.`;
  }
}
function validateCommand(collector, extensionId, command, seenCommandIds) {
  const entryId = typeof command?.id === "string" ? command.id : undefined;
  if (!checkRequiredString(collector, extensionId, "command.id", command?.id)) {
    return;
  }
  const id = command.id;
  if (seenCommandIds.has(id)) {
    collector.add("duplicate-command-id", `Extension "${extensionId}" declares command ID "${id}" more than once; rename or remove the duplicate.`, extensionId, id);
  } else {
    seenCommandIds.add(id);
  }
  if (!id.startsWith(`${extensionId}.`)) {
    collector.add("unowned-command-id", `Command "${id}" is not owned by extension "${extensionId}"; prefix it with "${extensionId}." (e.g. "${extensionId}.${id.replace(/^.*\./, "")}").`, extensionId, id);
  }
  checkRequiredString(collector, extensionId, "command.title", command.title, id);
  checkRequiredString(collector, extensionId, "command.description", command.description, id);
  if (!KNOWN_V2_COMMAND_SCOPES.includes(command.scope)) {
    collector.add("unsupported-command-scope", `Command "${id}" uses unsupported scope ${JSON.stringify(command.scope)}; use one of: ${KNOWN_V2_COMMAND_SCOPES.join(", ")}.`, extensionId, id);
  }
  for (const capability of command.requiredCapabilities ?? []) {
    if (blank(capability)) {
      collector.add("malformed-command", `Command "${id}" lists an empty required capability; remove it or name a capability ID.`, extensionId, id);
    }
  }
  if (command.input !== undefined) {
    const shapeError = checkV2SchemaShape(command.input, `command "${id}" input schema`);
    if (shapeError) {
      collector.add("malformed-schema", shapeError, extensionId, id);
    }
  }
  if (command.result !== undefined) {
    const shapeError = checkV2SchemaShape(command.result, `command "${id}" result schema`);
    if (shapeError) {
      collector.add("malformed-schema", shapeError, extensionId, id);
    }
  }
}
function validateSetting(collector, extensionId, setting, seenSettingIds) {
  const entryId = typeof setting?.id === "string" ? setting.id : undefined;
  if (!checkRequiredString(collector, extensionId, "setting.id", setting?.id)) {
    return;
  }
  const id = setting.id;
  if (seenSettingIds.has(id)) {
    collector.add("duplicate-setting-id", `Extension "${extensionId}" declares setting ID "${id}" more than once; rename or remove the duplicate.`, extensionId, id);
  } else {
    seenSettingIds.add(id);
  }
  if (!id.startsWith(`${extensionId}.`)) {
    collector.add("unowned-setting-id", `Setting "${id}" is not owned by extension "${extensionId}"; prefix it with "${extensionId}." so the host can namespace persisted values.`, extensionId, id);
  }
  checkRequiredString(collector, extensionId, "setting.label", setting.label, id);
  if (!KNOWN_V2_SETTING_TYPES.includes(setting.type)) {
    collector.add("malformed-setting-options", `Setting "${id}" uses unsupported type ${JSON.stringify(setting.type)}; use one of: ${KNOWN_V2_SETTING_TYPES.join(", ")}.`, extensionId, id);
    return;
  }
  if (setting.type === "enum") {
    const options = setting.options ?? [];
    if (options.length === 0 || options.some((option) => typeof option?.label !== "string" || !option.label.trim() || typeof option?.value !== "string" || !option.value.trim())) {
      collector.add("malformed-setting-options", `Setting "${id}" is an enum with no usable options; declare at least one option with a non-empty label and value.`, extensionId, id);
    } else if (typeof setting.defaultValue === "string" && !options.some((option) => option.value === setting.defaultValue)) {
      collector.add("malformed-setting-default", `Setting "${id}" defaults to ${JSON.stringify(setting.defaultValue)} which is not one of its options (${options.map((option) => JSON.stringify(option.value)).join(", ")}).`, extensionId, id);
      return;
    }
  } else if (setting.options !== undefined) {
    collector.add("malformed-setting-options", `Setting "${id}" of type "${setting.type}" must not declare options; options are only valid for enum settings.`, extensionId, id);
  }
  const mismatch = defaultMatchesType(setting);
  if (mismatch) {
    collector.add("malformed-setting-default", `Setting "${id}" ${mismatch}`, extensionId, id);
  }
}
function validateContribution(collector, extensionId, contribution, seenContributionIds, commandIds) {
  const entryId = typeof contribution?.id === "string" ? contribution.id : undefined;
  if (!checkRequiredString(collector, extensionId, "contribution.id", contribution?.id)) {
    return;
  }
  const id = contribution.id;
  if (seenContributionIds.has(id)) {
    collector.add("duplicate-contribution-id", `Extension "${extensionId}" declares contribution ID "${id}" more than once; rename or remove the duplicate.`, extensionId, id);
  } else {
    seenContributionIds.add(id);
  }
  if (!id.startsWith(`${extensionId}.`)) {
    collector.add("unowned-contribution-id", `Contribution "${id}" is not owned by extension "${extensionId}"; prefix it with "${extensionId}." so disable/unregister removes exactly this extension's UI.`, extensionId, id);
  }
  if (!KNOWN_V2_CONTRIBUTION_TYPES.includes(contribution.type)) {
    collector.add("unsupported-contribution-type", `Contribution "${id}" uses unsupported type ${JSON.stringify(contribution.type)}; use one of: ${KNOWN_V2_CONTRIBUTION_TYPES.join(", ")}.`, extensionId, id);
  }
  if (typeof contribution.commandId !== "string" || !commandIds.has(contribution.commandId)) {
    collector.add("unresolved-command-ref", `Contribution "${id}" references unknown command ${JSON.stringify(contribution.commandId)}; declare that command in the same definition.`, extensionId, id);
  }
}
function validateDefinition(definition) {
  const collector = new Collector;
  const extensionId = typeof definition?.id === "string" ? definition.id : undefined;
  if (!checkRequiredString(collector, extensionId, "id", definition?.id)) {
    collector.throwIfAny();
  }
  const id = definition.id;
  if (!EXTENSION_ID_PATTERN.test(id)) {
    collector.add("malformed-extension-id", `Extension ID ${JSON.stringify(id)} is not a valid namespace; use lowercase letters, digits, and hyphens (e.g. "make-pack-v2").`, id);
  }
  checkRequiredString(collector, id, "name", definition.name);
  if (checkRequiredString(collector, id, "version", definition.version)) {
    if (!PACKAGE_VERSION_PATTERN.test(definition.version)) {
      collector.add("malformed-extension-version", `Extension "${id}" version ${JSON.stringify(definition.version)} is not a package version; use major.minor.patch (e.g. "0.1.0"). The package version never substitutes for apiVersion.`, id);
    }
  }
  checkRequiredString(collector, id, "description", definition.description);
  if (typeof definition.apiVersion !== "number" || !SUPPORTED_V2_API_VERSIONS.includes(definition.apiVersion)) {
    const received = definition.apiVersion === 1 ? "1, which is the v1 extension contract — v1 definitions stay on the v1 host and are never registered here" : JSON.stringify(definition.apiVersion);
    collector.add("unsupported-api-version", `Extension "${id}" targets unsupported API version ${received}; supported v2 versions: ${SUPPORTED_V2_API_VERSIONS.join(", ")}. See version.ts for the API/product/runtime version rules.`, id);
  }
  for (const permission of definition.permissions ?? []) {
    if (!isKnownV2Permission(permission)) {
      collector.add("unknown-permission", `Extension "${id}" requests unknown permission ${JSON.stringify(permission)}; known v2 permissions: ${KNOWN_V2_PERMISSIONS.join(", ")}.`, id);
    }
  }
  if (!Array.isArray(definition.commands) || definition.commands.length === 0) {
    collector.add("no-commands", `Extension "${id}" declares no commands; declare at least one command so registration has observable behavior.`, id);
  }
  const seenCommandIds = new Set;
  for (const command of definition.commands ?? []) {
    validateCommand(collector, id, command, seenCommandIds);
  }
  const seenSettingIds = new Set;
  for (const setting of definition.settings ?? []) {
    validateSetting(collector, id, setting, seenSettingIds);
  }
  const seenContributionIds = new Set;
  for (const contribution of definition.contributions ?? []) {
    validateContribution(collector, id, contribution, seenContributionIds, seenCommandIds);
  }
  const seenDocsRefIds = new Set;
  for (const docsRef of definition.docsRefs ?? []) {
    if (!checkRequiredString(collector, id, "docsRef.id", docsRef?.id)) {
      continue;
    }
    if (!checkRequiredString(collector, id, "docsRef.title", docsRef?.title, docsRef.id)) {
      continue;
    }
    if (seenDocsRefIds.has(docsRef.id)) {
      collector.add("duplicate-docs-ref-id", `Extension "${id}" declares docs reference ID "${docsRef.id}" more than once; rename or remove the duplicate.`, id, docsRef.id);
    } else {
      seenDocsRefIds.add(docsRef.id);
    }
  }
  for (const [hook, ref] of Object.entries(definition.lifecycle ?? {})) {
    if (typeof ref?.commandId !== "string" || !seenCommandIds.has(ref.commandId)) {
      collector.add("unresolved-command-ref", `Lifecycle hook "${hook}" references unknown command ${JSON.stringify(ref?.commandId)}; point it at a command declared in the same definition or remove the hook.`, id);
    }
  }
  collector.throwIfAny();
}
function cloneDefinition(definition) {
  return JSON.parse(JSON.stringify(definition));
}

class ExtensionV2Registry {
  definitions = new Map;
  register(definition) {
    validateDefinition(definition);
    if (this.definitions.has(definition.id)) {
      throw new ExtensionV2RegistrationError([
        {
          code: "duplicate-extension-id",
          message: `Extension "${definition.id}" is already registered; unregister it first or choose a different namespace.`,
          extensionId: definition.id
        }
      ]);
    }
    this.definitions.set(definition.id, cloneDefinition(definition));
  }
  has(extensionId) {
    return this.definitions.has(extensionId);
  }
  unregister(extensionId) {
    this.definitions.delete(extensionId);
  }
  get(extensionId) {
    const definition = this.definitions.get(extensionId);
    return definition ? cloneDefinition(definition) : undefined;
  }
  ids() {
    return Array.from(this.definitions.keys());
  }
  list() {
    return Array.from(this.definitions.values(), cloneDefinition);
  }
  buildCatalog() {
    return {
      apiVersion: SUPPORTED_V2_API_VERSIONS[0],
      entries: Array.from(this.definitions.values(), toCatalogEntry)
    };
  }
}
// packages/yard-core/src/extensions-v2/invocation.ts
var V2_PAYLOAD_LIMITS = {
  maxBodyBytes: 262144,
  maxInputBytes: 65536,
  maxFileIds: 500
};
var fallbackCounter = 0;
function createV2InvocationId() {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef?.randomUUID) {
    return `vinv_${cryptoRef.randomUUID()}`;
  }
  fallbackCounter += 1;
  return `vinv_fallback-${Date.now().toString(36)}-${fallbackCounter.toString(36)}-${Math.floor(Math.random() * 4294967295).toString(36)}`;
}
function resolveV2Ownership(registry, extensionId, commandId) {
  const definition = registry.get(extensionId);
  if (!definition) {
    return {
      ok: false,
      failure: {
        ok: false,
        code: "extension-unknown",
        message: `Extension "${extensionId}" is not registered.`,
        extensionId,
        commandId
      }
    };
  }
  const command = definition.commands.find((entry) => entry.id === commandId);
  if (!command) {
    const ownedElsewhere = commandId.includes(".") && registry.list().some((other) => other.id !== extensionId && other.commands.some((entry) => entry.id === commandId));
    if (ownedElsewhere) {
      return {
        ok: false,
        failure: {
          ok: false,
          code: "command-unowned",
          message: `Command "${commandId}" is not owned by extension "${extensionId}"; invoke it through its owning extension.`,
          extensionId,
          commandId
        }
      };
    }
    return {
      ok: false,
      failure: {
        ok: false,
        code: "command-unknown",
        message: `Command "${commandId}" is not declared by extension "${extensionId}".`,
        extensionId,
        commandId
      }
    };
  }
  return { ok: true, definition, command };
}
// packages/yard-core/src/extensions-v2/selection.ts
function selectionFailure(message) {
  return { ok: false, failure: { ok: false, code: "selection-invalid", message } };
}
function parseV2SelectionSnapshot(raw) {
  if (raw === undefined || raw === null) {
    return { ok: true, snapshot: { fileIds: [] } };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return selectionFailure("Selection must be an object with file IDs, not a path or list.");
  }
  const record = raw;
  for (const pathKey of ["paths", "filePaths", "file", "directories"]) {
    if (record[pathKey] !== undefined) {
      return selectionFailure(`Selection key "${pathKey}" is not accepted; send Library file IDs and the host resolves them. A client file path is never authorization.`);
    }
  }
  const fileIds = record.fileIds ?? [];
  if (!Array.isArray(fileIds)) {
    return selectionFailure("Selection fileIds must be an array of Library file ID strings.");
  }
  if (fileIds.length > V2_PAYLOAD_LIMITS.maxFileIds) {
    return {
      ok: false,
      failure: {
        ok: false,
        code: "payload-too-large",
        message: `Selection holds ${fileIds.length} file ID(s); the limit is ${V2_PAYLOAD_LIMITS.maxFileIds}. Narrow the selection and retry.`
      }
    };
  }
  const seen = new Set;
  const ids = [];
  for (const candidate of fileIds) {
    if (typeof candidate !== "string" || !candidate.trim()) {
      return selectionFailure("Every selection file ID must be a non-empty string.");
    }
    if (!seen.has(candidate)) {
      seen.add(candidate);
      ids.push(candidate);
    }
  }
  const snapshot = { fileIds: ids };
  if (record.folderPath !== undefined) {
    if (typeof record.folderPath !== "string" || !record.folderPath.trim()) {
      return selectionFailure("Selection folderPath must be a non-empty string when provided.");
    }
    snapshot.folderPath = record.folderPath;
  }
  if (record.collectionId !== undefined) {
    if (typeof record.collectionId !== "string" || !record.collectionId.trim()) {
      return selectionFailure("Selection collectionId must be a non-empty string when provided.");
    }
    snapshot.collectionId = record.collectionId;
  }
  if (record.dropFileCount !== undefined) {
    if (typeof record.dropFileCount !== "number" || !Number.isInteger(record.dropFileCount) || record.dropFileCount < 0) {
      return selectionFailure("Selection dropFileCount must be a non-negative integer when provided.");
    }
    snapshot.dropFileCount = record.dropFileCount;
  }
  return { ok: true, snapshot };
}
function resolveByIds(snapshot, ports, opts) {
  const found = ports.getFilesByIds(snapshot.fileIds);
  const byId = new Map(found.map((file) => [file.id, file]));
  const missing = snapshot.fileIds.filter((id) => {
    const file = byId.get(id);
    return !file || file.removedAt !== null;
  });
  if (missing.length > 0) {
    return {
      ok: false,
      failure: {
        ok: false,
        code: "selection-unresolvable",
        message: `Selection references ${missing.length} sound(s) outside the Library index (${missing.slice(0, 5).map((id) => JSON.stringify(id)).join(", ")}${missing.length > 5 ? ", …" : ""}); refresh the selection and retry.`,
        extensionId: opts.extensionId,
        commandId: opts.commandId
      }
    };
  }
  const files = snapshot.fileIds.map((id) => byId.get(id)).filter((file) => file.removedAt === null);
  if (!opts.allowEmpty && files.length === 0) {
    return {
      ok: false,
      failure: {
        ok: false,
        code: "selection-empty",
        message: "This command needs at least one selected sound; select Library items and retry.",
        extensionId: opts.extensionId,
        commandId: opts.commandId
      }
    };
  }
  return { ok: true, selection: { files } };
}
function defaultV2SelectionResolvers(command, extensionId) {
  const byIds = (snapshot, ports) => resolveByIds(snapshot, ports, {
    allowEmpty: command.requiresSelection !== true,
    commandId: command.id,
    extensionId
  });
  const scoped = (kind) => (snapshot, ports) => {
    if (kind === "folder") {
      if (!snapshot.folderPath) {
        return {
          ok: false,
          failure: {
            ok: false,
            code: "selection-invalid",
            message: "This command needs a folder context; open it from a folder and retry.",
            extensionId,
            commandId: command.id
          }
        };
      }
      return { ok: true, selection: { files: [], folderPath: snapshot.folderPath } };
    }
    if (kind === "collection") {
      if (!snapshot.collectionId) {
        return {
          ok: false,
          failure: {
            ok: false,
            code: "selection-invalid",
            message: "This command needs a Collection context; open it from a Collection and retry.",
            extensionId,
            commandId: command.id
          }
        };
      }
      if (ports.collectionExists && !ports.collectionExists(snapshot.collectionId)) {
        return {
          ok: false,
          failure: {
            ok: false,
            code: "selection-unresolvable",
            message: `Collection ${JSON.stringify(snapshot.collectionId)} is not in the Library; refresh and retry.`,
            extensionId,
            commandId: command.id
          }
        };
      }
      return { ok: true, selection: { files: [], collectionId: snapshot.collectionId } };
    }
    if (kind === "drop") {
      if (!snapshot.dropFileCount || snapshot.dropFileCount < 1) {
        return {
          ok: false,
          failure: {
            ok: false,
            code: "selection-empty",
            message: "This command needs at least one dropped file; drop sounds onto the target and retry.",
            extensionId,
            commandId: command.id
          }
        };
      }
      return { ok: true, selection: { files: [] } };
    }
    return { ok: true, selection: { files: [] } };
  };
  return {
    selection: byIds,
    file: byIds,
    folder: scoped("folder"),
    collection: scoped("collection"),
    global: scoped("global"),
    drop: scoped("drop")
  };
}
async function resolveV2Selection(snapshot, command, extensionId, ports, overrides) {
  const table = defaultV2SelectionResolvers(command, extensionId);
  const resolver = overrides?.[command.scope] ?? table[command.scope];
  return resolver(snapshot, ports);
}
// packages/yard-core/src/extensions-v2/availability.ts
function isReadonlySet(value) {
  return value instanceof Set;
}
function hasCapability(capabilities, id) {
  if (isReadonlySet(capabilities))
    return capabilities.has(id);
  if (Array.isArray(capabilities))
    return capabilities.includes(id);
  return capabilities[id] === true;
}
function hasPermission(granted, permission) {
  if (isReadonlySet(granted))
    return granted.has(permission);
  if (Array.isArray(granted))
    return granted.includes(permission);
  return false;
}
function deny(code, reason) {
  return { available: false, code, reason };
}
function evaluateV2Availability(definition, command, context, state) {
  if (!state.enabled) {
    return deny("disabled", `“${command.title}” is unavailable because extension “${definition.name}” is disabled. Enable it to use this command.`);
  }
  const fileIds = context.fileIds ?? [];
  switch (command.scope) {
    case "global":
      break;
    case "selection":
      if (command.requiresSelection === true && fileIds.length === 0) {
        return deny("selection-required", `“${command.title}” needs at least one selected sound; select Library items first.`);
      }
      break;
    case "file":
      if (fileIds.length !== 1) {
        return deny("context-mismatch", `“${command.title}” works on exactly one sound; select a single Library item (currently ${fileIds.length}).`);
      }
      break;
    case "folder":
      if (!context.folderPath) {
        return deny("context-mismatch", `“${command.title}” works on a folder; open it from a folder context.`);
      }
      break;
    case "collection":
      if (!context.collectionId) {
        return deny("context-mismatch", `“${command.title}” works on a Collection; open it from a Collection.`);
      }
      break;
    case "drop":
      if (!context.dropFileCount || context.dropFileCount < 1) {
        return deny("selection-empty", `“${command.title}” needs at least one dropped file; drop sounds onto the target first.`);
      }
      break;
    default:
      return deny("context-mismatch", `“${command.title}” declares an unsupported scope; the extension needs an update.`);
  }
  if (context.input !== undefined && command.input !== undefined) {
    const invalid = validateV2Value(command.input, context.input);
    if (invalid) {
      return deny("input-invalid", `“${command.title}” cannot run with the current input: ${invalid}`);
    }
  }
  for (const capability of command.requiredCapabilities ?? []) {
    if (!hasCapability(state.capabilities, capability)) {
      return deny("capability-unavailable", `“${command.title}” needs the “${capability}” capability, which is not available in this runtime.`);
    }
  }
  for (const permission of definition.permissions) {
    if (!hasPermission(state.grantedPermissions, permission)) {
      return deny("permission-denied", `“${command.title}” needs the “${permission}” permission, which is not granted to extension “${definition.name}”.`);
    }
  }
  return { available: true };
}
function evaluateV2SnapshotAvailability(definition, command, snapshot, input, state) {
  return evaluateV2Availability(definition, command, {
    fileIds: snapshot.fileIds,
    folderPath: snapshot.folderPath,
    collectionId: snapshot.collectionId,
    dropFileCount: snapshot.dropFileCount,
    input
  }, state);
}
function availabilityFailureCode(code) {
  switch (code) {
    case "disabled":
      return "extension-disabled";
    case "context-mismatch":
      return "context-unsupported";
    case "selection-required":
    case "selection-empty":
      return "selection-empty";
    case "input-invalid":
      return "input-invalid";
    case "capability-unavailable":
      return "capability-unavailable";
    case "permission-denied":
      return "permission-denied";
  }
}
// packages/yard-core/src/extensions-v2/operations.ts
class V2OperationError extends Error {
  failureCode;
  constructor(failureCode, message) {
    super(message);
    this.failureCode = failureCode;
    this.name = "V2OperationError";
  }
}
function denied(permission, extensionId) {
  return new V2OperationError("permission-denied", `Extension "${extensionId}" lacks the "${permission}" permission for this operation; grant it to use this command.`);
}
function denyAllV2Operations(extensionId) {
  const deny2 = () => {
    throw denied("library:read", extensionId);
  };
  const denyAsync = async () => deny2();
  return {
    library: {
      getFile: () => deny2(),
      listPage: () => deny2()
    },
    selection: {
      sourceNames: () => [],
      resolveSource: () => denyAsync()
    },
    files: {
      readFile: () => denyAsync(),
      copyToOutput: () => denyAsync(),
      createOutputText: () => denyAsync(),
      copyFromSource: () => denyAsync()
    },
    archive: {
      createZip: () => denyAsync()
    },
    settings: {
      get: () => deny2(),
      set: () => deny2(),
      reset: () => deny2()
    },
    state: {
      read: () => deny2(),
      write: () => deny2(),
      remove: () => deny2()
    },
    jobs: {
      reportProgress: () => {},
      throwIfCancelled: () => {}
    },
    plans: {
      prepare: () => deny2()
    },
    workspace: {
      ownedPaths: () => [],
      dispose: async () => ({ removed: [] })
    }
  };
}

// packages/yard-core/src/extensions-v2/plans.ts
var V2_PLAN_TTL_MS = 15 * 60000;
var V2_PLAN_MAX_TTL_MS = 60 * 60000;
var MAX_V2_PLANS = 200;
var planCounter = 0;
function createPlanId() {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef?.randomUUID)
    return `vplan_${cryptoRef.randomUUID()}`;
  planCounter += 1;
  return `vplan_fallback-${Date.now().toString(36)}-${planCounter.toString(36)}-${Math.floor(Math.random() * 4294967295).toString(36)}`;
}
function canonicalV2PlanJson(value) {
  if (value === null || value === undefined)
    return "null";
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalV2PlanJson(entry)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => `${JSON.stringify(key)}:${canonicalV2PlanJson(entry)}`);
    return `{${entries.join(",")}}`;
  }
  const text = JSON.stringify(value);
  if (text === undefined)
    throw new Error("unserializable plan value");
  return text;
}
function bindingHashFor(targets, options) {
  const text = canonicalV2PlanJson({ targets, options: options ?? null });
  let hash = 2166136261;
  for (let index = 0;index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
function checkPreview(preview) {
  if (typeof preview.summary !== "string" || !preview.summary.trim()) {
    throw new V2OperationError("input-invalid", "Plan preview needs a non-empty summary.");
  }
  if (!Array.isArray(preview.tables)) {
    throw new V2OperationError("input-invalid", "Plan preview tables must be an array.");
  }
  for (const table of preview.tables) {
    if (typeof table.id !== "string" || !table.id.trim()) {
      throw new V2OperationError("input-invalid", "Every preview table needs a non-empty id.");
    }
    if (!Array.isArray(table.columns) || table.columns.some((column) => typeof column !== "string")) {
      throw new V2OperationError("input-invalid", `Preview table ${JSON.stringify(table.id)} needs string columns.`);
    }
    if (!Array.isArray(table.rows) || table.rows.some((row) => !Array.isArray(row) || row.some((cell) => typeof cell !== "string"))) {
      throw new V2OperationError("input-invalid", `Preview table ${JSON.stringify(table.id)} needs rows of strings.`);
    }
  }
  if (!Array.isArray(preview.notices) || preview.notices.some((notice) => typeof notice !== "object" || notice === null || !["info", "warning", "error"].includes(notice.tone) || typeof notice.message !== "string")) {
    throw new V2OperationError("input-invalid", "Plan preview notices must carry a tone and a message.");
  }
  if (preview.reversibility !== "reversible-app-change" && preview.reversibility !== "job-temp-cleanup" && preview.reversibility !== "irreversible-files") {
    throw new V2OperationError("input-invalid", "Plan preview must declare reversibility: reversible-app-change, job-temp-cleanup, or irreversible-files. Generic undo is never promised.");
  }
  if (typeof preview.reversibilityNote !== "string" || !preview.reversibilityNote.trim()) {
    throw new V2OperationError("input-invalid", "Plan preview needs a reversibility note for the review screen.");
  }
  if (preview.details !== undefined) {
    try {
      const text = JSON.stringify(preview.details);
      if (text === undefined)
        throw new Error("unserializable");
    } catch {
      throw new V2OperationError("input-invalid", "Plan preview details must be JSON-serializable.");
    }
  }
}
function lookupCommand(registry, extensionId, commandId) {
  const definition = registry.get(extensionId);
  const command = definition?.commands.find((entry) => entry.id === commandId);
  if (!definition || !command) {
    throw new V2OperationError("command-unknown", `Command "${commandId}" is not declared by extension "${extensionId}".`);
  }
  return { definition, command };
}
function planFailure(code, message) {
  return new V2OperationError(code, message);
}

class V2PlanManager {
  registry;
  plans = new Map;
  clock;
  nowMs;
  constructor(registry, options) {
    this.registry = registry;
    this.clock = options?.clock ?? (() => new Date().toISOString());
    this.nowMs = options?.nowMs ?? (() => Date.now());
  }
  pendingCount() {
    let count = 0;
    for (const record of this.plans.values()) {
      if (record.state === "pending")
        count += 1;
    }
    return count;
  }
  prepare(binding, spec) {
    const { command } = lookupCommand(this.registry, binding.extensionId, binding.commandId);
    if (!spec || typeof spec !== "object") {
      throw planFailure("input-invalid", "Plan spec must be an object.");
    }
    const fileIds = spec.targets?.fileIds;
    if (!Array.isArray(fileIds) || fileIds.some((id) => typeof id !== "string" || !id.trim())) {
      throw planFailure("input-invalid", "Plan targets need a fileIds array of non-empty strings.");
    }
    if (spec.options !== undefined && command.input !== undefined) {
      const invalid = validateV2Value(command.input, spec.options);
      if (invalid) {
        throw planFailure("input-invalid", `Plan options are invalid: ${invalid}`);
      }
    }
    try {
      canonicalV2PlanJson({ targets: spec.targets, options: spec.options ?? null });
    } catch {
      throw planFailure("input-invalid", "Plan targets/options must be JSON-serializable.");
    }
    checkPreview(spec.preview);
    const grantIds = spec.grantIds ?? [];
    if (grantIds.some((id) => typeof id !== "string" || !id.trim())) {
      throw planFailure("input-invalid", "Plan grant IDs must be non-empty strings.");
    }
    const ttlMs = Math.max(1, Math.min(V2_PLAN_MAX_TTL_MS, Math.floor(spec.ttlMs ?? V2_PLAN_TTL_MS)));
    const createdAt = this.clock();
    const record = {
      planId: createPlanId(),
      extensionId: binding.extensionId,
      commandId: binding.commandId,
      invocationId: binding.invocationId,
      targets: { fileIds: [...fileIds] },
      bindingHash: bindingHashFor({ fileIds: [...fileIds] }, spec.options ?? null),
      options: spec.options ?? null,
      grantIds: [...grantIds],
      requiredPermissions: [...spec.requiredPermissions ?? binding.effectivePermissions],
      capabilities: [...binding.capabilities],
      preview: {
        summary: spec.preview.summary,
        tables: spec.preview.tables.map((table) => ({
          ...table,
          columns: [...table.columns],
          rows: table.rows.map((row) => [...row])
        })),
        notices: spec.preview.notices.map((notice) => ({ ...notice })),
        ...spec.preview.details !== undefined ? { details: JSON.parse(JSON.stringify(spec.preview.details)) } : {},
        reversibility: spec.preview.reversibility,
        reversibilityNote: spec.preview.reversibilityNote
      },
      destructive: command.destructive === true || spec.destructive === true,
      createdAt,
      expiresAt: new Date(this.nowMs() + ttlMs).toISOString(),
      state: "pending"
    };
    this.plans.set(record.planId, record);
    this.evict();
    return { ...record };
  }
  review(planId, extensionId) {
    const record = this.requireLive(planId, extensionId);
    record.reviewedAt = this.clock();
    return this.toReview(record);
  }
  checkForApply(planId, extensionId, echoed) {
    const record = this.requireLive(planId, extensionId);
    if (echoed.targets === undefined || echoed.options === undefined) {
      throw planFailure("plan-altered", `Plan "${planId}" needs its targets and options echoed back exactly; refresh the preview and retry.`);
    }
    let echoedHash;
    try {
      const targets = echoed.targets;
      if (!targets || !Array.isArray(targets.fileIds)) {
        throw new Error("malformed");
      }
      echoedHash = bindingHashFor({ fileIds: [...targets.fileIds] }, echoed.options ?? null);
    } catch (error) {
      if (error instanceof V2OperationError)
        throw error;
      throw planFailure("plan-altered", `Plan "${planId}" echo is malformed; refresh the preview and retry.`);
    }
    if (echoedHash !== record.bindingHash) {
      throw planFailure("plan-altered", `Plan "${planId}" changed since review (targets or options differ); refresh the preview and prepare a new plan.`);
    }
    if (record.destructive && !record.reviewedAt) {
      throw planFailure("review-required", `Plan "${planId}" is destructive; review it before applying. A client confirmed flag is not sufficient.`);
    }
    return { ...record };
  }
  markConsumed(planId) {
    const record = this.plans.get(planId);
    if (record)
      record.state = "consumed";
  }
  peek(planId) {
    const record = this.plans.get(planId);
    return record ? { ...record } : null;
  }
  requireLive(planId, extensionId) {
    const record = this.plans.get(planId);
    if (!record || record.extensionId !== extensionId) {
      throw planFailure("plan-unknown", `Plan "${planId}" is unknown; it may have expired, been evicted, or belonged to a restarted process. Prepare a new plan.`);
    }
    if (record.state === "consumed") {
      throw planFailure("plan-consumed", `Plan "${planId}" already ran; a retry prepares a new plan with fresh authorization. Consumed plans never run twice.`);
    }
    if (record.expiresAt <= this.clock()) {
      throw planFailure("plan-expired", `Plan "${planId}" expired at ${record.expiresAt}; prepare a new plan and renew any grants it needs.`);
    }
    return record;
  }
  toReview(record) {
    return {
      planId: record.planId,
      extensionId: record.extensionId,
      commandId: record.commandId,
      summary: record.preview.summary,
      tables: record.preview.tables,
      notices: record.preview.notices,
      ...record.preview.details !== undefined ? { details: record.preview.details } : {},
      targets: { fileIds: [...record.targets.fileIds] },
      options: record.options === null ? null : JSON.parse(JSON.stringify(record.options)),
      destructive: record.destructive,
      reversibility: record.preview.reversibility,
      reversibilityNote: record.preview.reversibilityNote,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      reviewedAt: record.reviewedAt ?? this.clock()
    };
  }
  evict() {
    if (this.plans.size <= MAX_V2_PLANS)
      return;
    const now = this.clock();
    for (const [id, record] of this.plans) {
      if (this.plans.size <= MAX_V2_PLANS)
        return;
      if (record.expiresAt <= now)
        this.plans.delete(id);
    }
    if (this.plans.size <= MAX_V2_PLANS)
      return;
    for (const [id, record] of this.plans) {
      if (this.plans.size <= MAX_V2_PLANS)
        return;
      if (record.state === "consumed")
        this.plans.delete(id);
    }
  }
}

// packages/yard-core/src/extensions-v2/jobs.ts
var MAX_CONCURRENT_V2_JOBS = 2;
var MAX_V2_JOB_HISTORY = 100;
var MAX_V2_JOB_SNAPSHOT_RETAINED = 50;
var V2_JOB_MAX_TRACKED_ERRORS = 50;
var V2_JOB_SNAPSHOT_VERSION = 1;

class V2JobCancelledError extends Error {
  jobId;
  constructor(jobId) {
    super(`Job "${jobId}" was cancelled; stop writing and unwind.`);
    this.jobId = jobId;
    this.name = "V2JobCancelledError";
  }
}
function isV2JobCancellation(error) {
  return error instanceof V2JobCancelledError;
}
function persistedV2JobRecord(record) {
  const copy = {
    ...record,
    progress: { ...record.progress },
    partial: { ...record.partial, failed: [...record.partial.failed] },
    outputs: [...record.outputs]
  };
  delete copy.value;
  return copy;
}
function isTerminal(state) {
  return state === "succeeded" || state === "failed" || state === "cancelled" || state === "interrupted";
}
var jobCounter = 0;
function createJobId() {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef?.randomUUID)
    return `vjob_${cryptoRef.randomUUID()}`;
  jobCounter += 1;
  return `vjob_fallback-${Date.now().toString(36)}-${jobCounter.toString(36)}-${Math.floor(Math.random() * 4294967295).toString(36)}`;
}
function emptyPartial() {
  return { succeeded: 0, failed: [], incomplete: false };
}

class V2JobManager {
  entries = new Map;
  order = [];
  idempotency = new Map;
  clock;
  maxConcurrent;
  maxHistory;
  onTransition;
  constructor(options) {
    this.clock = options?.clock ?? (() => new Date().toISOString());
    this.maxConcurrent = Math.max(1, Math.floor(options?.maxConcurrent ?? MAX_CONCURRENT_V2_JOBS));
    this.maxHistory = Math.max(1, Math.floor(options?.maxHistory ?? MAX_V2_JOB_HISTORY));
    this.onTransition = options?.onTransition;
  }
  getJob(jobId) {
    const entry = this.entries.get(jobId);
    return entry ? { ...entry.record } : null;
  }
  listJobs(cursor, limit) {
    const bounded = Math.max(1, Math.min(50, Math.floor(limit ?? 20)));
    const newestFirst = [...this.order].reverse();
    const start = cursor ? Number.parseInt(cursor, 10) : 0;
    const offset = Number.isFinite(start) && start > 0 ? Math.floor(start) : 0;
    const page = newestFirst.slice(offset, offset + bounded);
    const next = offset + page.length;
    return {
      jobs: page.flatMap((id) => {
        const entry = this.entries.get(id);
        return entry ? [{ ...entry.record }] : [];
      }),
      nextCursor: next < newestFirst.length ? String(next) : null
    };
  }
  submit(spec) {
    const denied2 = spec.gate?.() ?? null;
    if (denied2) {
      throw new Error(denied2);
    }
    if (spec.idempotencyKey !== undefined) {
      const key = idempotencyKeyFor(spec.extensionId, spec.commandId, spec.idempotencyKey);
      const existingId = this.idempotency.get(key);
      const existing = existingId ? this.entries.get(existingId) : undefined;
      if (existing) {
        return { record: { ...existing.record }, duplicate: true };
      }
    }
    const now = this.clock();
    const record = {
      jobId: createJobId(),
      invocationId: spec.invocationId,
      ...spec.idempotencyKey !== undefined ? { idempotencyKey: spec.idempotencyKey } : {},
      extensionId: spec.extensionId,
      commandId: spec.commandId,
      state: "queued",
      createdAt: now,
      progress: { completed: 0, total: null, updatedAt: now },
      partial: emptyPartial(),
      outputs: [],
      ...spec.destination ? { destination: { ...spec.destination } } : {}
    };
    this.entries.set(record.jobId, {
      record,
      gate: spec.gate,
      run: spec.run,
      cancelRequested: false,
      waiters: []
    });
    this.order.push(record.jobId);
    if (spec.idempotencyKey !== undefined) {
      this.idempotency.set(idempotencyKeyFor(spec.extensionId, spec.commandId, spec.idempotencyKey), record.jobId);
    }
    this.evictHistory();
    this.emit(record);
    this.pump();
    const entry = this.entries.get(record.jobId);
    return { record: { ...entry ? entry.record : record }, duplicate: false };
  }
  requestCancel(jobId) {
    const entry = this.entries.get(jobId);
    if (!entry)
      return null;
    if (isTerminal(entry.record.state))
      return { ...entry.record };
    const now = this.clock();
    if (entry.record.state === "queued") {
      entry.record = {
        ...entry.record,
        state: "cancelled",
        cancellationRequestedAt: now,
        stoppedAt: now,
        finishedAt: now
      };
      this.settleEntry(entry);
      return { ...entry.record };
    }
    entry.cancelRequested = true;
    entry.record = { ...entry.record, state: "cancellation-requested", cancellationRequestedAt: now };
    this.emit(entry.record);
    return { ...entry.record };
  }
  cancelExtensionJobs(extensionId, reason) {
    let queued = 0;
    let running = 0;
    for (const entry of this.entries.values()) {
      if (entry.record.extensionId !== extensionId || isTerminal(entry.record.state))
        continue;
      if (entry.record.state === "queued") {
        const now = this.clock();
        entry.record = {
          ...entry.record,
          state: "cancelled",
          cancellationRequestedAt: now,
          stoppedAt: now,
          finishedAt: now,
          error: { code: "extension-disabled", message: reason }
        };
        queued += 1;
        this.settleEntry(entry);
      } else {
        this.requestCancel(entry.record.jobId);
        running += 1;
      }
    }
    this.pump();
    return { queued, running };
  }
  reporterFor(jobId) {
    return {
      reportProgress: (completed, total) => {
        const entry = this.entries.get(jobId);
        if (!entry || isTerminal(entry.record.state))
          return;
        entry.record = {
          ...entry.record,
          progress: { completed, total, updatedAt: this.clock() }
        };
        this.emit(entry.record);
      },
      throwIfCancelled: () => {
        const entry = this.entries.get(jobId);
        if (entry?.cancelRequested)
          throw new V2JobCancelledError(jobId);
      }
    };
  }
  waitFor(jobId) {
    const entry = this.entries.get(jobId);
    if (!entry)
      return Promise.reject(new Error(`Job "${jobId}" is unknown.`));
    if (isTerminal(entry.record.state))
      return Promise.resolve({ ...entry.record });
    return new Promise((resolve) => {
      entry.waiters.push(resolve);
    });
  }
  snapshot(limit = MAX_V2_JOB_SNAPSHOT_RETAINED) {
    const bounded = Math.max(1, Math.floor(limit));
    return {
      version: V2_JOB_SNAPSHOT_VERSION,
      exportedAt: this.clock(),
      jobs: this.order.slice(-bounded).flatMap((id) => {
        const entry = this.entries.get(id);
        return entry ? [persistedV2JobRecord(entry.record)] : [];
      })
    };
  }
  restoreSnapshot(snapshot) {
    let restored = 0;
    let interrupted = 0;
    let ignored = 0;
    if (typeof snapshot !== "object" || snapshot === null)
      return { restored, interrupted, ignored };
    const jobs = snapshot.jobs;
    if (!Array.isArray(jobs))
      return { restored, interrupted, ignored };
    const now = this.clock();
    for (const raw of jobs) {
      const parsed = parseSnapshotRecord(raw);
      if (!parsed) {
        ignored += 1;
        continue;
      }
      if (this.entries.has(parsed.jobId))
        continue;
      if (!isTerminal(parsed.state)) {
        parsed.state = "interrupted";
        parsed.stoppedAt = now;
        parsed.finishedAt = now;
        parsed.recovery = {
          status: "interrupted-by-restart",
          knownOutputs: [...parsed.outputs],
          cleanup: "Review owned outputs before retrying; rerun with a fresh invocation key and fresh authorization."
        };
        interrupted += 1;
      }
      this.entries.set(parsed.jobId, { record: parsed, cancelRequested: false, waiters: [] });
      this.order.push(parsed.jobId);
      if (parsed.idempotencyKey !== undefined) {
        this.idempotency.set(idempotencyKeyFor(parsed.extensionId, parsed.commandId, parsed.idempotencyKey), parsed.jobId);
      }
      restored += 1;
    }
    this.evictHistory();
    return { restored, interrupted, ignored };
  }
  runningCount() {
    let count = 0;
    for (const entry of this.entries.values()) {
      if (entry.record.state === "running" || entry.record.state === "cancellation-requested") {
        count += 1;
      }
    }
    return count;
  }
  pump() {
    while (this.runningCount() < this.maxConcurrent) {
      const next = this.order.map((id) => this.entries.get(id)).find((entry) => entry?.record.state === "queued");
      if (!next || !next.run)
        return;
      const denied2 = next.gate?.() ?? null;
      if (denied2) {
        const now2 = this.clock();
        next.record = {
          ...next.record,
          state: "cancelled",
          cancellationRequestedAt: now2,
          stoppedAt: now2,
          finishedAt: now2,
          error: { code: "extension-disabled", message: denied2 }
        };
        this.settleEntry(next);
        continue;
      }
      const now = this.clock();
      next.record = { ...next.record, state: "running", startedAt: now };
      this.emit(next.record);
      const run = next.run;
      const context = {
        jobId: next.record.jobId,
        invocationId: next.record.invocationId,
        extensionId: next.record.extensionId,
        reporter: this.reporterFor(next.record.jobId)
      };
      Promise.resolve().then(() => run(context)).then((completion) => this.completeJob(next.record.jobId, completion), (error) => this.failJob(next.record.jobId, error));
    }
  }
  completeJob(jobId, completion) {
    const entry = this.entries.get(jobId);
    if (!entry || isTerminal(entry.record.state))
      return;
    const now = this.clock();
    const failed = (completion.failed ?? []).slice(0, V2_JOB_MAX_TRACKED_ERRORS);
    const partial = {
      succeeded: Math.max(0, Math.floor(completion.succeeded ?? entry.record.partial.succeeded)),
      failed,
      incomplete: completion.incomplete ?? false,
      ...completion.incompleteReason !== undefined ? { incompleteReason: completion.incompleteReason } : {}
    };
    if (completion.error) {
      entry.record = {
        ...entry.record,
        state: "failed",
        partial,
        outputs: completion.outputs ?? entry.record.outputs,
        error: { ...completion.error },
        stoppedAt: now,
        finishedAt: now
      };
    } else {
      entry.record = {
        ...entry.record,
        state: "succeeded",
        partial,
        outputs: completion.outputs ?? entry.record.outputs,
        ...completion.value !== undefined ? { value: completion.value } : {},
        stoppedAt: now,
        finishedAt: now
      };
    }
    this.settleEntry(entry);
    this.pump();
  }
  failJob(jobId, error) {
    const entry = this.entries.get(jobId);
    if (!entry || isTerminal(entry.record.state))
      return;
    const now = this.clock();
    if (isV2JobCancellation(error) || entry.cancelRequested) {
      entry.record = {
        ...entry.record,
        state: "cancelled",
        stoppedAt: now,
        finishedAt: now
      };
      this.settleEntry(entry);
      this.pump();
      return;
    }
    const code = isV2OperationFailure(error) ? error.failureCode : "handler-failed";
    entry.record = {
      ...entry.record,
      state: "failed",
      error: { code, message: error instanceof Error ? error.message : String(error) },
      stoppedAt: now,
      finishedAt: now
    };
    this.settleEntry(entry);
    this.pump();
  }
  settleEntry(entry) {
    this.emit(entry.record);
    const waiters = entry.waiters.splice(0);
    const record = { ...entry.record };
    for (const waiter of waiters)
      waiter({ ...record });
    entry.run = undefined;
    this.evictHistory();
  }
  evictHistory() {
    while (this.order.length > this.maxHistory) {
      const oldestId = this.order[0];
      const oldest = oldestId ? this.entries.get(oldestId) : undefined;
      if (!oldest || !isTerminal(oldest.record.state))
        return;
      this.order.shift();
      this.entries.delete(oldestId);
      if (oldest.record.idempotencyKey !== undefined) {
        const key = idempotencyKeyFor(oldest.record.extensionId, oldest.record.commandId, oldest.record.idempotencyKey);
        if (this.idempotency.get(key) === oldestId)
          this.idempotency.delete(key);
      }
    }
  }
  emit(record) {
    this.onTransition?.({ ...record });
  }
}
function isV2OperationFailure(error) {
  return typeof error === "object" && error !== null && "failureCode" in error && typeof error.failureCode === "string";
}
function idempotencyKeyFor(extensionId, commandId, key) {
  return `${extensionId} ${commandId} ${key}`;
}
var IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
function sanitizeV2IdempotencyKey(raw) {
  if (raw === undefined)
    return;
  if (typeof raw !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(raw)) {
    throw new Error("idempotencyKey must be 1-128 characters of letters, digits, dot, underscore, colon, or hyphen.");
  }
  return raw;
}
function parseSnapshotRecord(raw) {
  if (typeof raw !== "object" || raw === null)
    return null;
  const candidate = raw;
  if (typeof candidate.jobId !== "string" || typeof candidate.invocationId !== "string")
    return null;
  if (typeof candidate.extensionId !== "string" || typeof candidate.commandId !== "string")
    return null;
  if (!isJobState(candidate.state))
    return null;
  if (typeof candidate.createdAt !== "string")
    return null;
  const progress = candidate.progress;
  const partial = candidate.partial;
  if (typeof progress !== "object" || progress === null || typeof progress.completed !== "number") {
    return null;
  }
  if (typeof partial !== "object" || partial === null)
    return null;
  return {
    jobId: candidate.jobId,
    invocationId: candidate.invocationId,
    ...typeof candidate.idempotencyKey === "string" ? { idempotencyKey: candidate.idempotencyKey } : {},
    extensionId: candidate.extensionId,
    commandId: candidate.commandId,
    state: candidate.state,
    createdAt: candidate.createdAt,
    ...typeof candidate.startedAt === "string" ? { startedAt: candidate.startedAt } : {},
    ...typeof candidate.finishedAt === "string" ? { finishedAt: candidate.finishedAt } : {},
    ...typeof candidate.cancellationRequestedAt === "string" ? { cancellationRequestedAt: candidate.cancellationRequestedAt } : {},
    ...typeof candidate.stoppedAt === "string" ? { stoppedAt: candidate.stoppedAt } : {},
    progress: {
      completed: progress.completed,
      total: typeof progress.total === "number" ? progress.total : null,
      updatedAt: typeof progress.updatedAt === "string" ? progress.updatedAt : candidate.createdAt
    },
    partial: {
      succeeded: typeof partial.succeeded === "number" ? partial.succeeded : 0,
      failed: Array.isArray(partial.failed) ? partial.failed.filter((item) => typeof item === "object" && item !== null && typeof item.id === "string" && typeof item.reason === "string") : [],
      incomplete: partial.incomplete === true,
      ...typeof partial.incompleteReason === "string" ? { incompleteReason: partial.incompleteReason } : {}
    },
    outputs: Array.isArray(candidate.outputs) ? candidate.outputs.filter((item) => typeof item === "string") : [],
    ...isDestination(candidate.destination) ? { destination: candidate.destination } : {},
    ...typeof candidate.error === "object" && candidate.error !== null ? { error: candidate.error } : {},
    ...typeof candidate.recovery === "object" && candidate.recovery !== null ? { recovery: candidate.recovery } : {}
  };
}
function isJobState(value) {
  return value === "queued" || value === "running" || value === "cancellation-requested" || value === "succeeded" || value === "failed" || value === "cancelled" || value === "interrupted";
}
function isDestination(value) {
  return typeof value === "object" && value !== null && typeof value.grantId === "string" && typeof value.rootPath === "string";
}

// packages/yard-core/src/extensions-v2/permissions.ts
function computeEffectiveV2Permissions(declared, approved) {
  const allowed = approved instanceof Set ? approved : new Set(approved);
  const effective = [];
  const seen = new Set;
  for (const permission of declared) {
    if (!isKnownV2Permission(permission))
      continue;
    if (seen.has(permission))
      continue;
    seen.add(permission);
    if (allowed.has(permission))
      effective.push(permission);
  }
  return effective;
}
function isV2ApprovalExpired(approval, now = new Date().toISOString()) {
  if (!approval.expiresAt)
    return false;
  return approval.expiresAt <= now;
}

class V2PermissionApprovals {
  clock;
  approvals = new Map;
  constructor(clock = () => new Date().toISOString()) {
    this.clock = clock;
  }
  setApproval(extensionId, permissions, options) {
    const known = permissions.filter(isKnownV2Permission);
    this.approvals.set(extensionId, {
      extensionId,
      permissions: [...new Set(known)],
      grantedAt: this.clock(),
      ...options?.expiresAt !== undefined ? { expiresAt: options.expiresAt } : {}
    });
  }
  revoke(extensionId) {
    this.approvals.delete(extensionId);
  }
  grantedPermissions(extensionId, now) {
    const approval = this.approvals.get(extensionId);
    if (!approval)
      return [];
    if (isV2ApprovalExpired(approval, now ?? this.clock()))
      return [];
    return [...approval.permissions];
  }
  effectivePermissions(definition, extensionId, now) {
    return computeEffectiveV2Permissions(definition.permissions, this.grantedPermissions(extensionId, now));
  }
  snapshot() {
    return [...this.approvals.values()].map((approval) => ({
      ...approval,
      permissions: [...approval.permissions]
    }));
  }
  restore(snapshot) {
    let restored = 0;
    let ignored = 0;
    const list = snapshot?.approvals;
    if (!Array.isArray(list))
      return { restored, ignored };
    for (const raw of list) {
      if (typeof raw !== "object" || raw === null) {
        ignored += 1;
        continue;
      }
      const candidate = raw;
      if (typeof candidate.extensionId !== "string" || !candidate.extensionId.trim()) {
        ignored += 1;
        continue;
      }
      if (!Array.isArray(candidate.permissions) || typeof candidate.grantedAt !== "string") {
        ignored += 1;
        continue;
      }
      const known = candidate.permissions.filter(isKnownV2Permission);
      this.approvals.set(candidate.extensionId, {
        extensionId: candidate.extensionId,
        permissions: [...new Set(known)],
        grantedAt: candidate.grantedAt,
        ...typeof candidate.expiresAt === "string" ? { expiresAt: candidate.expiresAt } : {}
      });
      restored += 1;
    }
    return { restored, ignored };
  }
}

// packages/yard-core/src/extensions-v2/host.ts
function fail(code, message, request, invocationId) {
  const failure = {
    ok: false,
    code,
    message,
    extensionId: request.extensionId,
    commandId: request.commandId
  };
  if (invocationId)
    failure.invocationId = invocationId;
  return failure;
}
function capabilityList(capabilities) {
  if (capabilities instanceof Set)
    return Array.from(capabilities);
  if (Array.isArray(capabilities))
    return [...capabilities];
  return Object.entries(capabilities).filter(([, present]) => present === true).map(([id]) => id);
}
function grantedList(granted) {
  return granted instanceof Set ? Array.from(granted) : [...granted];
}
function estimatedBytes(value) {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

class ExtensionV2Host {
  services;
  handlers = new Map;
  jobs;
  plans;
  constructor(services) {
    this.services = services;
    this.jobs = services.jobManager ?? new V2JobManager;
    this.plans = services.planManager ?? new V2PlanManager(services.registry);
  }
  registerHandler(extensionId, commandId, handler) {
    const ownership = resolveV2Ownership(this.services.registry, extensionId, commandId);
    if (!ownership.ok) {
      throw new Error(ownership.failure.message);
    }
    this.handlers.set(`${extensionId} ${commandId}`, handler);
  }
  hasHandler(extensionId, commandId) {
    return this.handlers.has(`${extensionId} ${commandId}`);
  }
  unregisterHandler(extensionId, commandId) {
    return this.handlers.delete(`${extensionId} ${commandId}`);
  }
  unregisterExtensionHandlers(extensionId) {
    const prefix = `${extensionId} `;
    const removed = [];
    for (const key of [...this.handlers.keys()]) {
      if (!key.startsWith(prefix))
        continue;
      this.handlers.delete(key);
      removed.push(key.slice(prefix.length));
    }
    return removed;
  }
  async preflight(request) {
    const invocationId = createV2InvocationId();
    const ownership = resolveV2Ownership(this.services.registry, request.extensionId, request.commandId);
    if (!ownership.ok) {
      return { ok: false, result: { ...ownership.failure, invocationId } };
    }
    const { definition, command } = ownership;
    if (!this.services.isEnabled(request.extensionId)) {
      return {
        ok: false,
        result: fail("extension-disabled", `Extension "${definition.name}" is disabled; enable it to run "${command.title}".`, request, invocationId)
      };
    }
    const parsed = parseV2SelectionSnapshot(request.selection);
    if (!parsed.ok) {
      return {
        ok: false,
        result: {
          ...parsed.failure,
          invocationId,
          extensionId: request.extensionId,
          commandId: request.commandId
        }
      };
    }
    const granted = grantedList(this.services.grantedPermissions(request.extensionId));
    const availability = evaluateV2SnapshotAvailability(definition, command, parsed.snapshot, request.input, {
      enabled: true,
      capabilities: this.services.capabilities,
      grantedPermissions: granted
    });
    if (!availability.available) {
      return {
        ok: false,
        result: fail(availabilityFailureCode(availability.code), availability.reason, request, invocationId)
      };
    }
    if (request.input !== undefined && command.input !== undefined) {
      if (estimatedBytes(request.input) > V2_PAYLOAD_LIMITS.maxInputBytes) {
        return {
          ok: false,
          result: fail("payload-too-large", `Input payload exceeds the ${V2_PAYLOAD_LIMITS.maxInputBytes}-byte limit; send a smaller payload.`, request, invocationId)
        };
      }
      const invalid = validateV2Value(command.input, request.input);
      if (invalid) {
        return {
          ok: false,
          result: fail("input-invalid", `Input for "${command.title}" is invalid: ${invalid}`, request, invocationId)
        };
      }
    }
    const resolved = await resolveV2Selection(parsed.snapshot, command, request.extensionId, this.services.ports, this.services.selectionResolvers);
    if (!resolved.ok) {
      return { ok: false, result: { ...resolved.failure, invocationId } };
    }
    const handler = this.handlers.get(`${request.extensionId} ${request.commandId}`);
    if (!handler) {
      return {
        ok: false,
        result: fail("handler-missing", `Command "${request.commandId}" has no registered handler; the extension needs an update.`, request, invocationId)
      };
    }
    const invocation = {
      invocationId,
      extensionId: request.extensionId,
      commandId: request.commandId,
      input: request.input ?? null,
      selection: parsed.snapshot,
      requestedAt: new Date().toISOString()
    };
    return {
      ok: true,
      invocation,
      definition,
      command,
      selection: parsed.snapshot,
      files: resolved.selection.files,
      ...resolved.selection.folderPath !== undefined ? { folderPath: resolved.selection.folderPath } : {},
      ...resolved.selection.collectionId !== undefined ? { collectionId: resolved.selection.collectionId } : {},
      effective: computeEffectiveV2Permissions(definition.permissions, granted)
    };
  }
  operationsFor(checked, reporter) {
    const { invocation, effective } = checked;
    const base = this.services.createOperations ? this.services.createOperations({
      extensionId: invocation.extensionId,
      invocationId: invocation.invocationId,
      effectivePermissions: effective,
      ...reporter ? { reporter } : {}
    }) : (() => {
      const denyAll = denyAllV2Operations(invocation.extensionId);
      const activeReporter = reporter;
      if (!activeReporter)
        return denyAll;
      return {
        ...denyAll,
        jobs: {
          reportProgress: (completed, total) => activeReporter.reportProgress(completed, total),
          throwIfCancelled: () => activeReporter.throwIfCancelled()
        }
      };
    })();
    const plans = {
      prepare: (spec) => {
        const record = this.plans.prepare({
          extensionId: invocation.extensionId,
          invocationId: invocation.invocationId,
          commandId: checked.command.id,
          effectivePermissions: effective,
          capabilities: capabilityList(this.services.capabilities)
        }, spec);
        return { planId: record.planId, expiresAt: record.expiresAt };
      }
    };
    return { ...base, plans };
  }
  handlerContext(checked, operations, plan, runMode = "direct") {
    return {
      invocation: checked.invocation,
      files: checked.files,
      ...checked.folderPath !== undefined ? { folderPath: checked.folderPath } : {},
      ...checked.collectionId !== undefined ? { collectionId: checked.collectionId } : {},
      runMode,
      capabilities: capabilityList(this.services.capabilities),
      permissions: checked.effective,
      operations,
      ...plan ? { plan } : {}
    };
  }
  async execute(request) {
    const checked = await this.preflight(request);
    if (!checked.ok)
      return checked.result;
    const { command } = checked;
    const operations = this.operationsFor(checked);
    let produced;
    try {
      produced = await this.handlers.get(`${checked.invocation.extensionId} ${checked.invocation.commandId}`)(this.handlerContext(checked, operations, undefined, "direct"));
    } catch (error) {
      if (error instanceof V2OperationError) {
        return fail(error.failureCode, error.message, request, checked.invocation.invocationId);
      }
      return fail("handler-failed", `Command "${command.title}" failed: ${error instanceof Error ? error.message : String(error)}`, request, checked.invocation.invocationId);
    }
    const invocationId = checked.invocation.invocationId;
    if (produced.kind === "review-required") {
      const record = this.plans.peek(produced.planId);
      if (!record || record.extensionId !== checked.invocation.extensionId || record.invocationId !== invocationId) {
        return fail("result-invalid", `Command "${command.title}" returned an unknown plan; prepare it with operations.plans.prepare first.`, request, invocationId);
      }
      return {
        ok: true,
        outcome: {
          kind: "review-required",
          invocationId,
          planId: record.planId,
          summary: record.preview.summary,
          expiresAt: record.expiresAt
        }
      };
    }
    if (produced.kind === "job") {
      return {
        ok: true,
        outcome: {
          kind: "job",
          invocationId,
          jobId: produced.jobId,
          state: produced.state
        }
      };
    }
    if (command.result !== undefined) {
      const invalid = validateV2Value(command.result, produced.value, "result");
      if (invalid) {
        return fail("result-invalid", `Command "${command.title}" produced an invalid result: ${invalid}`, request, invocationId);
      }
    }
    return { ok: true, outcome: { kind: "immediate", invocationId, value: produced.value } };
  }
  async submitJob(request) {
    let idempotencyKey;
    try {
      idempotencyKey = sanitizeV2IdempotencyKey(request.idempotencyKey);
    } catch (error) {
      return {
        ok: false,
        code: "input-invalid",
        message: error instanceof Error ? error.message : String(error),
        extensionId: request.extensionId,
        commandId: request.commandId
      };
    }
    const checked = await this.preflight(request);
    if (!checked.ok)
      return checked.result;
    const { command } = checked;
    const invocationId = checked.invocation.invocationId;
    const extensionId = checked.invocation.extensionId;
    const handler = this.handlers.get(`${extensionId} ${checked.invocation.commandId}`);
    const gate = () => this.services.isEnabled(extensionId) ? null : `Extension "${checked.definition.name}" is disabled; enable it to run "${command.title}".`;
    let submitted;
    try {
      submitted = this.jobs.submit({
        extensionId,
        commandId: checked.invocation.commandId,
        invocationId,
        ...idempotencyKey !== undefined ? { idempotencyKey } : {},
        gate,
        run: async (context) => {
          const operations = this.operationsFor(checked, context.reporter);
          let produced;
          try {
            produced = await handler(this.handlerContext(checked, operations, undefined, "job"));
          } catch (error) {
            if (error instanceof V2OperationError) {
              const completion = {
                error: { code: error.failureCode, message: error.message }
              };
              return completion;
            }
            throw error;
          }
          if (produced.kind === "review-required" || produced.kind === "job") {
            const completion = {
              error: {
                code: "result-invalid",
                message: `Command "${command.title}" returned "${produced.kind}" inside a job; jobs complete with immediate values.`
              }
            };
            return completion;
          }
          if (command.result !== undefined) {
            const invalid = validateV2Value(command.result, produced.value, "result");
            if (invalid) {
              const completion = {
                error: {
                  code: "result-invalid",
                  message: `Command "${command.title}" produced an invalid result: ${invalid}`
                }
              };
              return completion;
            }
          }
          return { value: produced.value, outputs: operations.workspace.ownedPaths() };
        }
      });
    } catch (error) {
      return {
        ok: false,
        code: "extension-disabled",
        message: error instanceof Error ? error.message : String(error),
        invocationId,
        extensionId,
        commandId: checked.invocation.commandId
      };
    }
    const state = submitted.record.state === "running" ? "running" : "queued";
    return {
      ok: true,
      outcome: {
        kind: "job",
        invocationId: submitted.record.invocationId,
        jobId: submitted.record.jobId,
        state,
        ...submitted.duplicate ? { duplicate: true } : {}
      }
    };
  }
  reviewPlan(planId) {
    const peeked = this.plans.peek(planId);
    if (!peeked) {
      return {
        ok: false,
        code: "plan-unknown",
        message: `Plan "${planId}" is unknown; it may have expired, been evicted, or belonged to a restarted process. Prepare a new plan.`
      };
    }
    try {
      return { ok: true, review: this.plans.review(planId, peeked.extensionId) };
    } catch (error) {
      if (error instanceof V2OperationError) {
        return {
          ok: false,
          code: error.failureCode,
          message: error.message,
          extensionId: peeked.extensionId,
          commandId: peeked.commandId
        };
      }
      throw error;
    }
  }
  async applyPlan(planId, echoed) {
    const peeked = this.plans.peek(planId);
    if (!peeked) {
      return {
        ok: false,
        code: "plan-unknown",
        message: `Plan "${planId}" is unknown; it may have expired, been evicted, or belonged to a restarted process. Prepare a new plan.`
      };
    }
    const request = {
      extensionId: peeked.extensionId,
      commandId: peeked.commandId
    };
    let record;
    try {
      record = this.plans.checkForApply(planId, peeked.extensionId, echoed);
    } catch (error) {
      if (error instanceof V2OperationError) {
        return {
          ok: false,
          code: error.failureCode,
          message: error.message,
          invocationId: peeked.invocationId,
          extensionId: peeked.extensionId,
          commandId: peeked.commandId
        };
      }
      throw error;
    }
    const ownership = resolveV2Ownership(this.services.registry, record.extensionId, record.commandId);
    if (!ownership.ok)
      return ownership.failure;
    const { definition, command } = ownership;
    if (!this.services.isEnabled(record.extensionId)) {
      return fail("extension-disabled", `Extension "${definition.name}" is disabled; enable it to apply this plan.`, request);
    }
    const granted = grantedList(this.services.grantedPermissions(record.extensionId));
    const effective = computeEffectiveV2Permissions(definition.permissions, granted);
    const effectiveSet = new Set(effective);
    const lapsed = record.requiredPermissions.filter((permission) => !effectiveSet.has(permission));
    if (lapsed.length > 0) {
      return fail("permission-denied", `Plan "${planId}" needs ${lapsed.map((permission) => `"${permission}"`).join(", ")} but approval lapsed since review; re-approve and prepare a new plan.`, request);
    }
    if (this.services.authorizeGrant) {
      for (const grantId of record.grantIds) {
        const authorized = this.services.authorizeGrant(grantId, record.extensionId);
        if (!authorized.ok) {
          return fail("permission-denied", `Plan "${planId}" needs destination grant "${grantId}" again: ${authorized.message}`, request);
        }
      }
    }
    const resolved = this.services.ports.getFilesByIds(record.targets.fileIds);
    const byId = new Map(resolved.map((file) => [file.id, file]));
    const changed = record.targets.fileIds.filter((id) => {
      const file = byId.get(id);
      return !file || file.removedAt !== null;
    });
    if (changed.length > 0) {
      return fail("plan-altered", `Plan "${planId}" targets changed since review (${changed.length} sound(s) left the Library index); refresh the preview and prepare a new plan.`, request);
    }
    const availability = evaluateV2SnapshotAvailability(definition, command, { fileIds: record.targets.fileIds }, record.options, {
      enabled: true,
      capabilities: this.services.capabilities,
      grantedPermissions: granted
    });
    if (!availability.available) {
      return fail(availabilityFailureCode(availability.code), availability.reason, request);
    }
    const handler = this.handlers.get(`${record.extensionId} ${record.commandId}`);
    if (!handler) {
      return fail("handler-missing", `Command "${record.commandId}" has no registered handler; the extension needs an update.`, request);
    }
    this.plans.markConsumed(planId);
    const invocation = {
      invocationId: createV2InvocationId(),
      extensionId: record.extensionId,
      commandId: record.commandId,
      input: record.options,
      selection: { fileIds: record.targets.fileIds },
      requestedAt: new Date().toISOString()
    };
    const checked = {
      ok: true,
      invocation,
      definition,
      command,
      selection: { fileIds: record.targets.fileIds },
      files: resolved.filter((file) => record.targets.fileIds.includes(file.id)),
      effective
    };
    const operations = this.operationsFor(checked);
    const plan = {
      planId: record.planId,
      targets: { fileIds: [...record.targets.fileIds] },
      options: record.options,
      ...record.reviewedAt ? { reviewedAt: record.reviewedAt } : {}
    };
    let produced;
    try {
      produced = await handler(this.handlerContext(checked, operations, plan, "apply"));
    } catch (error) {
      if (error instanceof V2OperationError) {
        return fail(error.failureCode, error.message, request, invocation.invocationId);
      }
      return fail("handler-failed", `Command "${command.title}" failed: ${error instanceof Error ? error.message : String(error)}`, request, invocation.invocationId);
    }
    if (produced.kind !== "immediate") {
      return fail("result-invalid", `Command "${command.title}" returned "${produced.kind}" on apply; apply completes with an immediate value.`, request, invocation.invocationId);
    }
    if (command.result !== undefined) {
      const invalid = validateV2Value(command.result, produced.value, "result");
      if (invalid) {
        return fail("result-invalid", `Command "${command.title}" produced an invalid result: ${invalid}`, request, invocation.invocationId);
      }
    }
    return { ok: true, outcome: { kind: "immediate", invocationId: invocation.invocationId, value: produced.value } };
  }
  getJob(jobId) {
    return this.jobs.getJob(jobId);
  }
  cancelJob(jobId) {
    return this.jobs.requestCancel(jobId);
  }
  cancelExtensionJobs(extensionId, reason) {
    return this.jobs.cancelExtensionJobs(extensionId, reason);
  }
}
// packages/yard-core/src/extensions-v2/grants.ts
var grantCounter = 0;
function createGrantId() {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef?.randomUUID)
    return `vgrant_${cryptoRef.randomUUID()}`;
  grantCounter += 1;
  return `vgrant_fallback-${Date.now().toString(36)}-${grantCounter.toString(36)}`;
}

class V2GrantStore {
  clock;
  grants = new Map;
  constructor(clock = () => new Date().toISOString()) {
    this.clock = clock;
  }
  issue(extensionId, rootPath, options) {
    const grant = {
      grantId: createGrantId(),
      extensionId,
      rootPath,
      grantedAt: this.clock(),
      ...options?.expiresAt !== undefined ? { expiresAt: options.expiresAt } : {}
    };
    this.grants.set(grant.grantId, grant);
    return { ...grant };
  }
  revoke(grantId) {
    this.grants.delete(grantId);
  }
  pruneExpired(now) {
    const at = now ?? this.clock();
    let removed = 0;
    for (const [id, grant] of this.grants) {
      if (grant.expiresAt !== undefined && grant.expiresAt <= at) {
        this.grants.delete(id);
        removed += 1;
      }
    }
    return removed;
  }
  authorize(grantId, extensionId, now) {
    if (!grantId) {
      return {
        ok: false,
        reason: "grant-missing",
        message: `Extension "${extensionId}" needs a destination grant for this output; choose an output folder first.`
      };
    }
    const grant = this.grants.get(grantId);
    if (!grant) {
      return {
        ok: false,
        reason: "grant-missing",
        message: `Destination grant "${grantId}" is unknown or was revoked; choose an output folder again.`
      };
    }
    if (grant.extensionId !== extensionId) {
      return {
        ok: false,
        reason: "grant-foreign",
        message: `Destination grant "${grantId}" belongs to another extension; each extension needs its own output grant.`
      };
    }
    const at = now ?? this.clock();
    if (grant.expiresAt !== undefined && grant.expiresAt <= at) {
      return {
        ok: false,
        reason: "grant-expired",
        message: `Destination grant "${grantId}" expired at ${grant.expiresAt}; choose an output folder again.`
      };
    }
    return { ok: true, grant: { ...grant } };
  }
}
// packages/yard-core/src/extensions-v2/source-grants.ts
var sourceGrantCounter = 0;
function createSourceGrantId() {
  const cryptoRef = globalThis.crypto;
  if (cryptoRef?.randomUUID)
    return `vsrc_${cryptoRef.randomUUID()}`;
  sourceGrantCounter += 1;
  return `vsrc_fallback-${Date.now().toString(36)}-${sourceGrantCounter.toString(36)}`;
}

class V2SourceGrantStore {
  clock;
  grants = new Map;
  constructor(clock = () => new Date().toISOString()) {
    this.clock = clock;
  }
  issue(extensionId, rootPath, options) {
    const grant = {
      grantId: createSourceGrantId(),
      extensionId,
      rootPath,
      grantedAt: this.clock(),
      ...options?.expiresAt !== undefined ? { expiresAt: options.expiresAt } : {}
    };
    this.grants.set(grant.grantId, grant);
    return { ...grant };
  }
  revoke(grantId) {
    this.grants.delete(grantId);
  }
  pruneExpired(now) {
    const at = now ?? this.clock();
    let removed = 0;
    for (const [id, grant] of this.grants) {
      if (grant.expiresAt !== undefined && grant.expiresAt <= at) {
        this.grants.delete(id);
        removed += 1;
      }
    }
    return removed;
  }
  authorize(grantId, extensionId, now) {
    if (!grantId) {
      return {
        ok: false,
        reason: "grant-missing",
        message: `Extension "${extensionId}" needs a readable source grant for this folder; choose a source folder first.`
      };
    }
    const grant = this.grants.get(grantId);
    if (!grant) {
      return {
        ok: false,
        reason: "grant-missing",
        message: `Source grant "${grantId}" is unknown or was revoked; choose a source folder again.`
      };
    }
    if (grant.extensionId !== extensionId) {
      return {
        ok: false,
        reason: "grant-foreign",
        message: `Source grant "${grantId}" belongs to another extension; each extension needs its own source grant.`
      };
    }
    const at = now ?? this.clock();
    if (grant.expiresAt !== undefined && grant.expiresAt <= at) {
      return {
        ok: false,
        reason: "grant-expired",
        message: `Source grant "${grantId}" expired at ${grant.expiresAt}; choose a source folder again.`
      };
    }
    return { ok: true, grant: { ...grant } };
  }
}
// packages/yard-core/src/extensions-v2/events.ts
class V2EventBus {
  listeners = new Map;
  sequence = 0;
  clock;
  constructor(options) {
    this.clock = options?.clock ?? (() => new Date().toISOString());
  }
  subscribe(type, listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set;
      this.listeners.set(type, set);
    }
    set.add(listener);
    let disposed = false;
    return () => {
      if (disposed)
        return;
      disposed = true;
      set.delete(listener);
    };
  }
  listenerCount(type) {
    if (type !== undefined)
      return this.listeners.get(type)?.size ?? 0;
    let total = 0;
    for (const set of this.listeners.values())
      total += set.size;
    return total;
  }
  emit(type, extensionId, detail) {
    this.sequence += 1;
    const payload = {
      sequence: this.sequence,
      at: this.clock(),
      type,
      extensionId,
      ...detail?.keys !== undefined ? { keys: [...detail.keys] } : {},
      ...detail?.jobId !== undefined ? { jobId: detail.jobId } : {},
      ...detail?.jobState !== undefined ? { jobState: detail.jobState } : {}
    };
    for (const key of [type, "*"]) {
      for (const listener of this.listeners.get(key) ?? []) {
        listener({ ...payload, ...payload.keys ? { keys: [...payload.keys] } : {} });
      }
    }
    return payload;
  }
  currentSequence() {
    return this.sequence;
  }
}
// packages/yard-core/src/services/library/scan-types.ts
var SUPPORTED_AUDIO_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".ogg",
  ".flac",
  ".aiff",
  ".m4a",
  ".aac"
];
function isSupportedAudioFile(fileName) {
  return createExtensionMatcher(SUPPORTED_AUDIO_EXTENSIONS)(fileName);
}
function createExtensionMatcher(extensions) {
  const normalized = new Set;
  for (const extension of extensions) {
    const lower = extension.toLowerCase();
    normalized.add(lower.startsWith(".") ? lower : `.${lower}`);
  }
  return (fileName) => {
    const lastDotIndex = fileName.lastIndexOf(".");
    if (lastDotIndex < 0) {
      return false;
    }
    return normalized.has(fileName.slice(lastDotIndex).toLowerCase());
  };
}
// packages/yard-core/src/async/map-concurrent.ts
async function mapConcurrent(values, concurrency, map) {
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error("Concurrency must be a positive integer");
  const results = new Array(values.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (next < values.length) {
      const index = next++;
      results[index] = await map(values[index], index);
    }
  }));
  return results;
}
// src/lib/scanner/filesystem.ts
var DEFAULT_DISCOVERY_BATCH_SIZE = 500;
async function existsReadableDirectory(dirPath) {
  const stat = await fs.stat(dirPath);
  if (!stat.isDirectory()) {
    throw new Error("Path is not a directory");
  }
  await fs.access(dirPath);
}
async function findFirstAudioFile(rootPath) {
  const dirsToProcess = [rootPath];
  while (dirsToProcess.length > 0) {
    const currentPath = dirsToProcess.pop();
    let entries;
    try {
      entries = await fs.readdir(currentPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        dirsToProcess.push(fullPath);
        continue;
      }
      if (entry.isFile() && isSupportedAudioFile(entry.name)) {
        return fullPath;
      }
    }
  }
  return null;
}
async function* streamAudioFileBatches(rootPath, options) {
  const batchSize = options?.batchSize ?? DEFAULT_DISCOVERY_BATCH_SIZE;
  const onDiscover = options?.onDiscover;
  const onError = options?.onError;
  const maxDepth = options?.maxDepth ?? 128;
  const dirsToProcess = [
    { directory: rootPath, depth: 0 }
  ];
  let currentBatch = [];
  while (dirsToProcess.length > 0) {
    const { directory: currentPath, depth } = dirsToProcess.pop();
    let entries;
    try {
      entries = await fs.readdir(currentPath, { withFileTypes: true });
    } catch (error) {
      onError?.(currentPath, error);
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth) {
          dirsToProcess.push({ directory: fullPath, depth: depth + 1 });
        } else {
          onError?.(fullPath, new Error("Maximum scan depth exceeded"));
        }
        continue;
      }
      if (!entry.isFile() || !isSupportedAudioFile(entry.name)) {
        continue;
      }
      currentBatch.push(fullPath);
      onDiscover?.(fullPath);
      if (currentBatch.length >= batchSize) {
        yield currentBatch;
        currentBatch = [];
      }
    }
  }
  if (currentBatch.length > 0) {
    yield currentBatch;
  }
}

class RealFileSystemSeam {
  async stat(filePath) {
    const stats = await fs.stat(filePath);
    return { size: stats.size, mtimeMs: stats.mtimeMs };
  }
  existsReadableDirectory(dirPath) {
    return existsReadableDirectory(dirPath);
  }
  findFirstAudioFile(rootPath) {
    return findFirstAudioFile(rootPath);
  }
  streamAudioFileBatches(rootPath, options) {
    return streamAudioFileBatches(rootPath, options);
  }
}
// src/lib/waveform-generator.ts
import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import path2 from "node:path";

// src/lib/waveform-decoder.ts
var import_ffmpeg_static = __toESM(require_ffmpeg_static(), 1);
import { spawn } from "node:child_process";
async function decodeWaveform(filePath, peakCount) {
  if (!import_ffmpeg_static.default)
    throw new Error("Waveform decoder is unavailable on this platform");
  const executable = import_ffmpeg_static.default.replace(/app\.asar([\\/])/, "app.asar.unpacked$1");
  const decoder = spawn(executable, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-protocol_whitelist",
    "file,pipe",
    "-threads",
    "1",
    "-i",
    filePath,
    "-map",
    "0:a:0",
    "-vn",
    "-sn",
    "-dn",
    "-threads",
    "1",
    "-f",
    "f32le",
    "-acodec",
    "pcm_f32le",
    "pipe:1"
  ], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  const exited = new Promise((resolve) => {
    decoder.once("error", (error) => resolve({ code: null, error }));
    decoder.once("close", (code) => resolve({ code }));
  });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    decoder.kill();
  }, 120000);
  timeout.unref();
  let bins = [];
  let blockSize = 128;
  let sum = 0;
  let count = 0;
  let total = 0;
  let remainder = Buffer.alloc(0);
  try {
    for await (const chunk of decoder.stdout) {
      const bytes = Buffer.concat([remainder, chunk]);
      const end = bytes.length - bytes.length % 4;
      for (let offset = 0;offset < end; offset += 4) {
        const sample = bytes.readFloatLE(offset);
        sum += Number.isFinite(sample) ? Math.min(1, Math.abs(sample)) : 0;
        count++;
        total++;
        if (count === blockSize) {
          bins.push({ sum, count });
          sum = 0;
          count = 0;
          if (bins.length === peakCount * 2) {
            bins = Array.from({ length: peakCount }, (_, i) => ({
              sum: bins[i * 2].sum + bins[i * 2 + 1].sum,
              count: bins[i * 2].count + bins[i * 2 + 1].count
            }));
            blockSize *= 2;
          }
        }
      }
      remainder = Buffer.from(bytes.subarray(end));
    }
    const result = await exited;
    if (result.error)
      throw result.error;
    if (timedOut)
      throw new Error("Waveform decoding timed out");
    if (result.code !== 0 || remainder.length)
      return null;
    if (count)
      bins.push({ sum, count });
    if (!total)
      return Array(peakCount).fill(0);
    const peaks = Array.from({ length: peakCount }, (_, index) => {
      const start = index * total / peakCount;
      const end = (index + 1) * total / peakCount;
      let amplitude = 0;
      for (let bin = Math.floor(start / blockSize);bin < bins.length && bin * blockSize < end; bin++) {
        const overlap = Math.min(end, bin * blockSize + bins[bin].count) - Math.max(start, bin * blockSize);
        amplitude += bins[bin].sum / bins[bin].count * Math.max(0, overlap);
      }
      return amplitude / (end - start);
    });
    const maximum = Math.max(...peaks, 0.001);
    return peaks.map((peak) => peak / maximum);
  } finally {
    clearTimeout(timeout);
    if (decoder.exitCode === null)
      decoder.kill();
    await exited;
  }
}

// src/lib/waveform-generator.ts
var WAVEFORM_PEAK_COUNT = 512;
var neutral = () => ({ peaks: Array(WAVEFORM_PEAK_COUNT).fill(0), supported: false });
async function generateWaveform(filePath) {
  if ([".mp3", ".ogg", ".opus", ".flac", ".aif", ".aiff", ".aac", ".m4a", ".mp4"].includes(path2.extname(filePath).toLowerCase())) {
    const peaks = await decodeWaveform(filePath, WAVEFORM_PEAK_COUNT);
    return peaks ? { peaks, supported: true } : neutral();
  }
  const file = await open(filePath, "r");
  try {
    const size = (await file.stat()).size;
    const header = Buffer.alloc(40);
    if ((await file.read(header, 0, 12, 0)).bytesRead !== 12 || header.toString("ascii", 0, 4) !== "RIFF" || header.toString("ascii", 8, 12) !== "WAVE")
      return neutral();
    const riffEnd = Math.min(size, header.readUInt32LE(4) + 8);
    let format = 0, channels = 0, bits = 0, alignment = 0;
    let dataStart = 0, dataLength = 0;
    for (let offset = 12;offset + 8 <= riffEnd; ) {
      if ((await file.read(header, 0, 8, offset)).bytesRead !== 8)
        return neutral();
      const id = header.toString("ascii", 0, 4);
      const length = header.readUInt32LE(4);
      const start = offset + 8;
      if (start + length > riffEnd)
        return neutral();
      if (id === "fmt ") {
        if (length < 16)
          return neutral();
        const readLength = Math.min(length, 40);
        if ((await file.read(header, 0, readLength, start)).bytesRead !== readLength)
          return neutral();
        format = header.readUInt16LE(0);
        channels = header.readUInt16LE(2);
        alignment = header.readUInt16LE(12);
        bits = header.readUInt16LE(14);
        if (format === 65534) {
          if (length < 40 || header.readUInt16LE(16) < 22 || header.toString("hex", 28, 40) !== "00001000800000aa00389b71")
            return neutral();
          format = header.readUInt32LE(24);
        }
      } else if (id === "data" && dataStart === 0) {
        dataStart = start;
        dataLength = length;
      }
      offset = start + length + length % 2;
    }
    const bytes = bits / 8;
    if (!channels || channels > 64 || alignment !== channels * bytes || !dataStart || !(format === 1 && [8, 16, 24, 32].includes(bits) || format === 3 && [32, 64].includes(bits)))
      return neutral();
    const frames = Math.floor(dataLength / alignment);
    if (!frames)
      return { peaks: Array(WAVEFORM_PEAK_COUNT).fill(0), supported: true };
    const peaks = Array(WAVEFORM_PEAK_COUNT).fill(0);
    const counts = Array(WAVEFORM_PEAK_COUNT).fill(0);
    const buffer = Buffer.alloc(Math.max(alignment, Math.floor(65536 / alignment) * alignment));
    let frame = 0;
    if (format === 1 && bits === 16) {
      while (frame < frames) {
        const wanted = Math.min(buffer.length, (frames - frame) * alignment);
        const { bytesRead } = await file.read(buffer, 0, wanted, dataStart + frame * alignment);
        if (bytesRead !== wanted)
          return neutral();
        const samples = new Int16Array(buffer.buffer, buffer.byteOffset, bytesRead / 2);
        let offset = 0;
        while (offset < samples.length) {
          const framesInBuffer = (samples.length - offset) / channels;
          const runEnd = Math.min(frame + framesInBuffer, Math.ceil((Math.min(WAVEFORM_PEAK_COUNT - 1, Math.floor(frame * WAVEFORM_PEAK_COUNT / frames)) + 1) * frames / WAVEFORM_PEAK_COUNT));
          const bin = Math.min(WAVEFORM_PEAK_COUNT - 1, Math.floor(frame * WAVEFORM_PEAK_COUNT / frames));
          for (;frame < runEnd; frame++) {
            for (let channel = 0;channel < channels; channel++) {
              peaks[bin] += Math.min(1, Math.abs(samples[offset++] / 32768));
              counts[bin]++;
            }
          }
        }
        await setImmediate();
      }
    } else {
      while (frame < frames) {
        const wanted = Math.min(buffer.length, (frames - frame) * alignment);
        const { bytesRead } = await file.read(buffer, 0, wanted, dataStart + frame * alignment);
        if (bytesRead !== wanted)
          return neutral();
        for (let offset = 0;offset < bytesRead; offset += alignment, frame++) {
          const bin = Math.min(WAVEFORM_PEAK_COUNT - 1, Math.floor(frame * WAVEFORM_PEAK_COUNT / frames));
          for (let channel = 0;channel < channels; channel++) {
            const pos = offset + channel * bytes;
            const sample = format === 3 ? bits === 32 ? buffer.readFloatLE(pos) : buffer.readDoubleLE(pos) : bits === 8 ? (buffer[pos] - 128) / 128 : buffer.readIntLE(pos, bytes) / 2 ** (bits - 1);
            peaks[bin] += Number.isFinite(sample) ? Math.min(1, Math.abs(sample)) : 0;
            counts[bin]++;
          }
        }
        await setImmediate();
      }
    }
    for (let i = 0;i < peaks.length; i++)
      peaks[i] = counts[i] ? peaks[i] / counts[i] : 0;
    const maximum = Math.max(...peaks, 0.001);
    return { peaks: peaks.map((peak) => peak / maximum), supported: true };
  } finally {
    await file.close();
  }
}
export {
  streamAudioFileBatches,
  mapConcurrent,
  isSupportedAudioFile,
  generateWaveform,
  WAVEFORM_PEAK_COUNT,
  RealFileSystemSeam
};
