#!/usr/bin/env node
import { createRequire as __fbeCreateRequire } from 'node:module';
const require = __fbeCreateRequire(import.meta.url);
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/util.js
var util, objectUtil, ZodParsedType, getParsedType;
var init_util = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/util.js"() {
    (function(util2) {
      util2.assertEqual = (_) => {
      };
      function assertIs2(_arg) {
      }
      util2.assertIs = assertIs2;
      function assertNever2(_x) {
        throw new Error();
      }
      util2.assertNever = assertNever2;
      util2.arrayToEnum = (items) => {
        const obj = {};
        for (const item of items) {
          obj[item] = item;
        }
        return obj;
      };
      util2.getValidEnumValues = (obj) => {
        const validKeys = util2.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
        const filtered = {};
        for (const k of validKeys) {
          filtered[k] = obj[k];
        }
        return util2.objectValues(filtered);
      };
      util2.objectValues = (obj) => {
        return util2.objectKeys(obj).map(function(e) {
          return obj[e];
        });
      };
      util2.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object2) => {
        const keys = [];
        for (const key in object2) {
          if (Object.prototype.hasOwnProperty.call(object2, key)) {
            keys.push(key);
          }
        }
        return keys;
      };
      util2.find = (arr, checker) => {
        for (const item of arr) {
          if (checker(item))
            return item;
        }
        return void 0;
      };
      util2.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
      function joinValues2(array2, separator = " | ") {
        return array2.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
      }
      util2.joinValues = joinValues2;
      util2.jsonStringifyReplacer = (_, value) => {
        if (typeof value === "bigint") {
          return value.toString();
        }
        return value;
      };
    })(util || (util = {}));
    (function(objectUtil2) {
      objectUtil2.mergeShapes = (first, second) => {
        return {
          ...first,
          ...second
          // second overwrites first
        };
      };
    })(objectUtil || (objectUtil = {}));
    ZodParsedType = util.arrayToEnum([
      "string",
      "nan",
      "number",
      "integer",
      "float",
      "boolean",
      "date",
      "bigint",
      "symbol",
      "function",
      "undefined",
      "null",
      "array",
      "object",
      "unknown",
      "promise",
      "void",
      "never",
      "map",
      "set"
    ]);
    getParsedType = (data) => {
      const t = typeof data;
      switch (t) {
        case "undefined":
          return ZodParsedType.undefined;
        case "string":
          return ZodParsedType.string;
        case "number":
          return Number.isNaN(data) ? ZodParsedType.nan : ZodParsedType.number;
        case "boolean":
          return ZodParsedType.boolean;
        case "function":
          return ZodParsedType.function;
        case "bigint":
          return ZodParsedType.bigint;
        case "symbol":
          return ZodParsedType.symbol;
        case "object":
          if (Array.isArray(data)) {
            return ZodParsedType.array;
          }
          if (data === null) {
            return ZodParsedType.null;
          }
          if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
            return ZodParsedType.promise;
          }
          if (typeof Map !== "undefined" && data instanceof Map) {
            return ZodParsedType.map;
          }
          if (typeof Set !== "undefined" && data instanceof Set) {
            return ZodParsedType.set;
          }
          if (typeof Date !== "undefined" && data instanceof Date) {
            return ZodParsedType.date;
          }
          return ZodParsedType.object;
        default:
          return ZodParsedType.unknown;
      }
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/ZodError.js
var ZodIssueCode, quotelessJson, ZodError;
var init_ZodError = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/ZodError.js"() {
    init_util();
    ZodIssueCode = util.arrayToEnum([
      "invalid_type",
      "invalid_literal",
      "custom",
      "invalid_union",
      "invalid_union_discriminator",
      "invalid_enum_value",
      "unrecognized_keys",
      "invalid_arguments",
      "invalid_return_type",
      "invalid_date",
      "invalid_string",
      "too_small",
      "too_big",
      "invalid_intersection_types",
      "not_multiple_of",
      "not_finite"
    ]);
    quotelessJson = (obj) => {
      const json = JSON.stringify(obj, null, 2);
      return json.replace(/"([^"]+)":/g, "$1:");
    };
    ZodError = class _ZodError extends Error {
      get errors() {
        return this.issues;
      }
      constructor(issues) {
        super();
        this.issues = [];
        this.addIssue = (sub) => {
          this.issues = [...this.issues, sub];
        };
        this.addIssues = (subs = []) => {
          this.issues = [...this.issues, ...subs];
        };
        const actualProto = new.target.prototype;
        if (Object.setPrototypeOf) {
          Object.setPrototypeOf(this, actualProto);
        } else {
          this.__proto__ = actualProto;
        }
        this.name = "ZodError";
        this.issues = issues;
      }
      format(_mapper) {
        const mapper = _mapper || function(issue2) {
          return issue2.message;
        };
        const fieldErrors = { _errors: [] };
        const processError = (error2) => {
          for (const issue2 of error2.issues) {
            if (issue2.code === "invalid_union") {
              issue2.unionErrors.map(processError);
            } else if (issue2.code === "invalid_return_type") {
              processError(issue2.returnTypeError);
            } else if (issue2.code === "invalid_arguments") {
              processError(issue2.argumentsError);
            } else if (issue2.path.length === 0) {
              fieldErrors._errors.push(mapper(issue2));
            } else {
              let curr = fieldErrors;
              let i = 0;
              while (i < issue2.path.length) {
                const el = issue2.path[i];
                const terminal = i === issue2.path.length - 1;
                if (!terminal) {
                  curr[el] = curr[el] || { _errors: [] };
                } else {
                  curr[el] = curr[el] || { _errors: [] };
                  curr[el]._errors.push(mapper(issue2));
                }
                curr = curr[el];
                i++;
              }
            }
          }
        };
        processError(this);
        return fieldErrors;
      }
      static assert(value) {
        if (!(value instanceof _ZodError)) {
          throw new Error(`Not a ZodError: ${value}`);
        }
      }
      toString() {
        return this.message;
      }
      get message() {
        return JSON.stringify(this.issues, util.jsonStringifyReplacer, 2);
      }
      get isEmpty() {
        return this.issues.length === 0;
      }
      flatten(mapper = (issue2) => issue2.message) {
        const fieldErrors = {};
        const formErrors = [];
        for (const sub of this.issues) {
          if (sub.path.length > 0) {
            const firstEl = sub.path[0];
            fieldErrors[firstEl] = fieldErrors[firstEl] || [];
            fieldErrors[firstEl].push(mapper(sub));
          } else {
            formErrors.push(mapper(sub));
          }
        }
        return { formErrors, fieldErrors };
      }
      get formErrors() {
        return this.flatten();
      }
    };
    ZodError.create = (issues) => {
      const error2 = new ZodError(issues);
      return error2;
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/locales/en.js
var errorMap, en_default;
var init_en = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/locales/en.js"() {
    init_ZodError();
    init_util();
    errorMap = (issue2, _ctx) => {
      let message;
      switch (issue2.code) {
        case ZodIssueCode.invalid_type:
          if (issue2.received === ZodParsedType.undefined) {
            message = "Required";
          } else {
            message = `Expected ${issue2.expected}, received ${issue2.received}`;
          }
          break;
        case ZodIssueCode.invalid_literal:
          message = `Invalid literal value, expected ${JSON.stringify(issue2.expected, util.jsonStringifyReplacer)}`;
          break;
        case ZodIssueCode.unrecognized_keys:
          message = `Unrecognized key(s) in object: ${util.joinValues(issue2.keys, ", ")}`;
          break;
        case ZodIssueCode.invalid_union:
          message = `Invalid input`;
          break;
        case ZodIssueCode.invalid_union_discriminator:
          message = `Invalid discriminator value. Expected ${util.joinValues(issue2.options)}`;
          break;
        case ZodIssueCode.invalid_enum_value:
          message = `Invalid enum value. Expected ${util.joinValues(issue2.options)}, received '${issue2.received}'`;
          break;
        case ZodIssueCode.invalid_arguments:
          message = `Invalid function arguments`;
          break;
        case ZodIssueCode.invalid_return_type:
          message = `Invalid function return type`;
          break;
        case ZodIssueCode.invalid_date:
          message = `Invalid date`;
          break;
        case ZodIssueCode.invalid_string:
          if (typeof issue2.validation === "object") {
            if ("includes" in issue2.validation) {
              message = `Invalid input: must include "${issue2.validation.includes}"`;
              if (typeof issue2.validation.position === "number") {
                message = `${message} at one or more positions greater than or equal to ${issue2.validation.position}`;
              }
            } else if ("startsWith" in issue2.validation) {
              message = `Invalid input: must start with "${issue2.validation.startsWith}"`;
            } else if ("endsWith" in issue2.validation) {
              message = `Invalid input: must end with "${issue2.validation.endsWith}"`;
            } else {
              util.assertNever(issue2.validation);
            }
          } else if (issue2.validation !== "regex") {
            message = `Invalid ${issue2.validation}`;
          } else {
            message = "Invalid";
          }
          break;
        case ZodIssueCode.too_small:
          if (issue2.type === "array")
            message = `Array must contain ${issue2.exact ? "exactly" : issue2.inclusive ? `at least` : `more than`} ${issue2.minimum} element(s)`;
          else if (issue2.type === "string")
            message = `String must contain ${issue2.exact ? "exactly" : issue2.inclusive ? `at least` : `over`} ${issue2.minimum} character(s)`;
          else if (issue2.type === "number")
            message = `Number must be ${issue2.exact ? `exactly equal to ` : issue2.inclusive ? `greater than or equal to ` : `greater than `}${issue2.minimum}`;
          else if (issue2.type === "bigint")
            message = `Number must be ${issue2.exact ? `exactly equal to ` : issue2.inclusive ? `greater than or equal to ` : `greater than `}${issue2.minimum}`;
          else if (issue2.type === "date")
            message = `Date must be ${issue2.exact ? `exactly equal to ` : issue2.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue2.minimum))}`;
          else
            message = "Invalid input";
          break;
        case ZodIssueCode.too_big:
          if (issue2.type === "array")
            message = `Array must contain ${issue2.exact ? `exactly` : issue2.inclusive ? `at most` : `less than`} ${issue2.maximum} element(s)`;
          else if (issue2.type === "string")
            message = `String must contain ${issue2.exact ? `exactly` : issue2.inclusive ? `at most` : `under`} ${issue2.maximum} character(s)`;
          else if (issue2.type === "number")
            message = `Number must be ${issue2.exact ? `exactly` : issue2.inclusive ? `less than or equal to` : `less than`} ${issue2.maximum}`;
          else if (issue2.type === "bigint")
            message = `BigInt must be ${issue2.exact ? `exactly` : issue2.inclusive ? `less than or equal to` : `less than`} ${issue2.maximum}`;
          else if (issue2.type === "date")
            message = `Date must be ${issue2.exact ? `exactly` : issue2.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue2.maximum))}`;
          else
            message = "Invalid input";
          break;
        case ZodIssueCode.custom:
          message = `Invalid input`;
          break;
        case ZodIssueCode.invalid_intersection_types:
          message = `Intersection results could not be merged`;
          break;
        case ZodIssueCode.not_multiple_of:
          message = `Number must be a multiple of ${issue2.multipleOf}`;
          break;
        case ZodIssueCode.not_finite:
          message = "Number must be finite";
          break;
        default:
          message = _ctx.defaultError;
          util.assertNever(issue2);
      }
      return { message };
    };
    en_default = errorMap;
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/errors.js
function setErrorMap(map) {
  overrideErrorMap = map;
}
function getErrorMap() {
  return overrideErrorMap;
}
var overrideErrorMap;
var init_errors = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/errors.js"() {
    init_en();
    overrideErrorMap = en_default;
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/parseUtil.js
function addIssueToContext(ctx, issueData) {
  const overrideMap = getErrorMap();
  const issue2 = makeIssue({
    issueData,
    data: ctx.data,
    path: ctx.path,
    errorMaps: [
      ctx.common.contextualErrorMap,
      // contextual error map is first priority
      ctx.schemaErrorMap,
      // then schema-bound map if available
      overrideMap,
      // then global override map
      overrideMap === en_default ? void 0 : en_default
      // then global default map
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue2);
}
var makeIssue, EMPTY_PATH, ParseStatus, INVALID, DIRTY, OK, isAborted, isDirty, isValid, isAsync;
var init_parseUtil = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/parseUtil.js"() {
    init_errors();
    init_en();
    makeIssue = (params) => {
      const { data, path, errorMaps, issueData } = params;
      const fullPath = [...path, ...issueData.path || []];
      const fullIssue = {
        ...issueData,
        path: fullPath
      };
      if (issueData.message !== void 0) {
        return {
          ...issueData,
          path: fullPath,
          message: issueData.message
        };
      }
      let errorMessage = "";
      const maps = errorMaps.filter((m) => !!m).slice().reverse();
      for (const map of maps) {
        errorMessage = map(fullIssue, { data, defaultError: errorMessage }).message;
      }
      return {
        ...issueData,
        path: fullPath,
        message: errorMessage
      };
    };
    EMPTY_PATH = [];
    ParseStatus = class _ParseStatus {
      constructor() {
        this.value = "valid";
      }
      dirty() {
        if (this.value === "valid")
          this.value = "dirty";
      }
      abort() {
        if (this.value !== "aborted")
          this.value = "aborted";
      }
      static mergeArray(status, results) {
        const arrayValue = [];
        for (const s of results) {
          if (s.status === "aborted")
            return INVALID;
          if (s.status === "dirty")
            status.dirty();
          arrayValue.push(s.value);
        }
        return { status: status.value, value: arrayValue };
      }
      static async mergeObjectAsync(status, pairs) {
        const syncPairs = [];
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          syncPairs.push({
            key,
            value
          });
        }
        return _ParseStatus.mergeObjectSync(status, syncPairs);
      }
      static mergeObjectSync(status, pairs) {
        const finalObject = {};
        for (const pair of pairs) {
          const { key, value } = pair;
          if (key.status === "aborted")
            return INVALID;
          if (value.status === "aborted")
            return INVALID;
          if (key.status === "dirty")
            status.dirty();
          if (value.status === "dirty")
            status.dirty();
          if (key.value !== "__proto__" && (typeof value.value !== "undefined" || pair.alwaysSet)) {
            finalObject[key.value] = value.value;
          }
        }
        return { status: status.value, value: finalObject };
      }
    };
    INVALID = Object.freeze({
      status: "aborted"
    });
    DIRTY = (value) => ({ status: "dirty", value });
    OK = (value) => ({ status: "valid", value });
    isAborted = (x) => x.status === "aborted";
    isDirty = (x) => x.status === "dirty";
    isValid = (x) => x.status === "valid";
    isAsync = (x) => typeof Promise !== "undefined" && x instanceof Promise;
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/typeAliases.js
var init_typeAliases = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/typeAliases.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/errorUtil.js
var errorUtil;
var init_errorUtil = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/helpers/errorUtil.js"() {
    (function(errorUtil2) {
      errorUtil2.errToObj = (message) => typeof message === "string" ? { message } : message || {};
      errorUtil2.toString = (message) => typeof message === "string" ? message : message?.message;
    })(errorUtil || (errorUtil = {}));
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/types.js
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap: errorMap2, invalid_type_error, required_error, description } = params;
  if (errorMap2 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap2)
    return { errorMap: errorMap2, description };
  const customMap = (iss, ctx) => {
    const { message } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message ?? ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: message ?? required_error ?? ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: message ?? invalid_type_error ?? ctx.defaultError };
  };
  return { errorMap: customMap, description };
}
function timeRegexSource(args) {
  let secondsRegexSource = `[0-5]\\d`;
  if (args.precision) {
    secondsRegexSource = `${secondsRegexSource}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    secondsRegexSource = `${secondsRegexSource}(\\.\\d+)?`;
  }
  const secondsQuantifier = args.precision ? "+" : "?";
  return `([01]\\d|2[0-3]):[0-5]\\d(:${secondsRegexSource})${secondsQuantifier}`;
}
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP(ip, version2) {
  if ((version2 === "v4" || !version2) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version2 === "v6" || !version2) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
function isValidJWT(jwt, alg) {
  if (!jwtRegex.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    if (!header)
      return false;
    const base642 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base642));
    if (typeof decoded !== "object" || decoded === null)
      return false;
    if ("typ" in decoded && decoded?.typ !== "JWT")
      return false;
    if (!decoded.alg)
      return false;
    if (alg && decoded.alg !== alg)
      return false;
    return true;
  } catch {
    return false;
  }
}
function isValidCidr(ip, version2) {
  if ((version2 === "v4" || !version2) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version2 === "v6" || !version2) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
function deepPartialify(schema) {
  if (schema instanceof ZodObject) {
    const newShape = {};
    for (const key in schema.shape) {
      const fieldSchema = schema.shape[key];
      newShape[key] = ZodOptional.create(deepPartialify(fieldSchema));
    }
    return new ZodObject({
      ...schema._def,
      shape: () => newShape
    });
  } else if (schema instanceof ZodArray) {
    return new ZodArray({
      ...schema._def,
      type: deepPartialify(schema.element)
    });
  } else if (schema instanceof ZodOptional) {
    return ZodOptional.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodNullable) {
    return ZodNullable.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodTuple) {
    return ZodTuple.create(schema.items.map((item) => deepPartialify(item)));
  } else {
    return schema;
  }
}
function mergeValues(a, b) {
  const aType = getParsedType(a);
  const bType = getParsedType(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b);
    const sharedKeys = util.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
function createZodEnum(values2, params) {
  return new ZodEnum({
    values: values2,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
function cleanParams(params, data) {
  const p = typeof params === "function" ? params(data) : typeof params === "string" ? { message: params } : params;
  const p2 = typeof p === "string" ? { message: p } : p;
  return p2;
}
function custom(check2, _params = {}, fatal) {
  if (check2)
    return ZodAny.create().superRefine((data, ctx) => {
      const r = check2(data);
      if (r instanceof Promise) {
        return r.then((r2) => {
          if (!r2) {
            const params = cleanParams(_params, data);
            const _fatal = params.fatal ?? fatal ?? true;
            ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
          }
        });
      }
      if (!r) {
        const params = cleanParams(_params, data);
        const _fatal = params.fatal ?? fatal ?? true;
        ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
      }
      return;
    });
  return ZodAny.create();
}
var ParseInputLazyPath, handleResult, ZodType, cuidRegex, cuid2Regex, ulidRegex, uuidRegex, nanoidRegex, jwtRegex, durationRegex, emailRegex, _emojiRegex, emojiRegex, ipv4Regex, ipv4CidrRegex, ipv6Regex, ipv6CidrRegex, base64Regex, base64urlRegex, dateRegexSource, dateRegex, ZodString, ZodNumber, ZodBigInt, ZodBoolean, ZodDate, ZodSymbol, ZodUndefined, ZodNull, ZodAny, ZodUnknown, ZodNever, ZodVoid, ZodArray, ZodObject, ZodUnion, getDiscriminator, ZodDiscriminatedUnion, ZodIntersection, ZodTuple, ZodRecord, ZodMap, ZodSet, ZodFunction, ZodLazy, ZodLiteral, ZodEnum, ZodNativeEnum, ZodPromise, ZodEffects, ZodOptional, ZodNullable, ZodDefault, ZodCatch, ZodNaN, BRAND, ZodBranded, ZodPipeline, ZodReadonly, late, ZodFirstPartyTypeKind, instanceOfType, stringType, numberType, nanType, bigIntType, booleanType, dateType, symbolType, undefinedType, nullType, anyType, unknownType, neverType, voidType, arrayType, objectType, strictObjectType, unionType, discriminatedUnionType, intersectionType, tupleType, recordType, mapType, setType, functionType, lazyType, literalType, enumType, nativeEnumType, promiseType, effectsType, optionalType, nullableType, preprocessType, pipelineType, ostring, onumber, oboolean, coerce, NEVER;
var init_types = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/types.js"() {
    init_ZodError();
    init_errors();
    init_errorUtil();
    init_parseUtil();
    init_util();
    ParseInputLazyPath = class {
      constructor(parent, value, path, key) {
        this._cachedPath = [];
        this.parent = parent;
        this.data = value;
        this._path = path;
        this._key = key;
      }
      get path() {
        if (!this._cachedPath.length) {
          if (Array.isArray(this._key)) {
            this._cachedPath.push(...this._path, ...this._key);
          } else {
            this._cachedPath.push(...this._path, this._key);
          }
        }
        return this._cachedPath;
      }
    };
    handleResult = (ctx, result) => {
      if (isValid(result)) {
        return { success: true, data: result.value };
      } else {
        if (!ctx.common.issues.length) {
          throw new Error("Validation failed but no issues detected.");
        }
        return {
          success: false,
          get error() {
            if (this._error)
              return this._error;
            const error2 = new ZodError(ctx.common.issues);
            this._error = error2;
            return this._error;
          }
        };
      }
    };
    ZodType = class {
      get description() {
        return this._def.description;
      }
      _getType(input) {
        return getParsedType(input.data);
      }
      _getOrReturnCtx(input, ctx) {
        return ctx || {
          common: input.parent.common,
          data: input.data,
          parsedType: getParsedType(input.data),
          schemaErrorMap: this._def.errorMap,
          path: input.path,
          parent: input.parent
        };
      }
      _processInputParams(input) {
        return {
          status: new ParseStatus(),
          ctx: {
            common: input.parent.common,
            data: input.data,
            parsedType: getParsedType(input.data),
            schemaErrorMap: this._def.errorMap,
            path: input.path,
            parent: input.parent
          }
        };
      }
      _parseSync(input) {
        const result = this._parse(input);
        if (isAsync(result)) {
          throw new Error("Synchronous parse encountered promise.");
        }
        return result;
      }
      _parseAsync(input) {
        const result = this._parse(input);
        return Promise.resolve(result);
      }
      parse(data, params) {
        const result = this.safeParse(data, params);
        if (result.success)
          return result.data;
        throw result.error;
      }
      safeParse(data, params) {
        const ctx = {
          common: {
            issues: [],
            async: params?.async ?? false,
            contextualErrorMap: params?.errorMap
          },
          path: params?.path || [],
          schemaErrorMap: this._def.errorMap,
          parent: null,
          data,
          parsedType: getParsedType(data)
        };
        const result = this._parseSync({ data, path: ctx.path, parent: ctx });
        return handleResult(ctx, result);
      }
      "~validate"(data) {
        const ctx = {
          common: {
            issues: [],
            async: !!this["~standard"].async
          },
          path: [],
          schemaErrorMap: this._def.errorMap,
          parent: null,
          data,
          parsedType: getParsedType(data)
        };
        if (!this["~standard"].async) {
          try {
            const result = this._parseSync({ data, path: [], parent: ctx });
            return isValid(result) ? {
              value: result.value
            } : {
              issues: ctx.common.issues
            };
          } catch (err) {
            if (err?.message?.toLowerCase()?.includes("encountered")) {
              this["~standard"].async = true;
            }
            ctx.common = {
              issues: [],
              async: true
            };
          }
        }
        return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid(result) ? {
          value: result.value
        } : {
          issues: ctx.common.issues
        });
      }
      async parseAsync(data, params) {
        const result = await this.safeParseAsync(data, params);
        if (result.success)
          return result.data;
        throw result.error;
      }
      async safeParseAsync(data, params) {
        const ctx = {
          common: {
            issues: [],
            contextualErrorMap: params?.errorMap,
            async: true
          },
          path: params?.path || [],
          schemaErrorMap: this._def.errorMap,
          parent: null,
          data,
          parsedType: getParsedType(data)
        };
        const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
        const result = await (isAsync(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
        return handleResult(ctx, result);
      }
      refine(check2, message) {
        const getIssueProperties = (val) => {
          if (typeof message === "string" || typeof message === "undefined") {
            return { message };
          } else if (typeof message === "function") {
            return message(val);
          } else {
            return message;
          }
        };
        return this._refinement((val, ctx) => {
          const result = check2(val);
          const setError = () => ctx.addIssue({
            code: ZodIssueCode.custom,
            ...getIssueProperties(val)
          });
          if (typeof Promise !== "undefined" && result instanceof Promise) {
            return result.then((data) => {
              if (!data) {
                setError();
                return false;
              } else {
                return true;
              }
            });
          }
          if (!result) {
            setError();
            return false;
          } else {
            return true;
          }
        });
      }
      refinement(check2, refinementData) {
        return this._refinement((val, ctx) => {
          if (!check2(val)) {
            ctx.addIssue(typeof refinementData === "function" ? refinementData(val, ctx) : refinementData);
            return false;
          } else {
            return true;
          }
        });
      }
      _refinement(refinement) {
        return new ZodEffects({
          schema: this,
          typeName: ZodFirstPartyTypeKind.ZodEffects,
          effect: { type: "refinement", refinement }
        });
      }
      superRefine(refinement) {
        return this._refinement(refinement);
      }
      constructor(def) {
        this.spa = this.safeParseAsync;
        this._def = def;
        this.parse = this.parse.bind(this);
        this.safeParse = this.safeParse.bind(this);
        this.parseAsync = this.parseAsync.bind(this);
        this.safeParseAsync = this.safeParseAsync.bind(this);
        this.spa = this.spa.bind(this);
        this.refine = this.refine.bind(this);
        this.refinement = this.refinement.bind(this);
        this.superRefine = this.superRefine.bind(this);
        this.optional = this.optional.bind(this);
        this.nullable = this.nullable.bind(this);
        this.nullish = this.nullish.bind(this);
        this.array = this.array.bind(this);
        this.promise = this.promise.bind(this);
        this.or = this.or.bind(this);
        this.and = this.and.bind(this);
        this.transform = this.transform.bind(this);
        this.brand = this.brand.bind(this);
        this.default = this.default.bind(this);
        this.catch = this.catch.bind(this);
        this.describe = this.describe.bind(this);
        this.pipe = this.pipe.bind(this);
        this.readonly = this.readonly.bind(this);
        this.isNullable = this.isNullable.bind(this);
        this.isOptional = this.isOptional.bind(this);
        this["~standard"] = {
          version: 1,
          vendor: "zod",
          validate: (data) => this["~validate"](data)
        };
      }
      optional() {
        return ZodOptional.create(this, this._def);
      }
      nullable() {
        return ZodNullable.create(this, this._def);
      }
      nullish() {
        return this.nullable().optional();
      }
      array() {
        return ZodArray.create(this);
      }
      promise() {
        return ZodPromise.create(this, this._def);
      }
      or(option) {
        return ZodUnion.create([this, option], this._def);
      }
      and(incoming) {
        return ZodIntersection.create(this, incoming, this._def);
      }
      transform(transform2) {
        return new ZodEffects({
          ...processCreateParams(this._def),
          schema: this,
          typeName: ZodFirstPartyTypeKind.ZodEffects,
          effect: { type: "transform", transform: transform2 }
        });
      }
      default(def) {
        const defaultValueFunc = typeof def === "function" ? def : () => def;
        return new ZodDefault({
          ...processCreateParams(this._def),
          innerType: this,
          defaultValue: defaultValueFunc,
          typeName: ZodFirstPartyTypeKind.ZodDefault
        });
      }
      brand() {
        return new ZodBranded({
          typeName: ZodFirstPartyTypeKind.ZodBranded,
          type: this,
          ...processCreateParams(this._def)
        });
      }
      catch(def) {
        const catchValueFunc = typeof def === "function" ? def : () => def;
        return new ZodCatch({
          ...processCreateParams(this._def),
          innerType: this,
          catchValue: catchValueFunc,
          typeName: ZodFirstPartyTypeKind.ZodCatch
        });
      }
      describe(description) {
        const This = this.constructor;
        return new This({
          ...this._def,
          description
        });
      }
      pipe(target) {
        return ZodPipeline.create(this, target);
      }
      readonly() {
        return ZodReadonly.create(this);
      }
      isOptional() {
        return this.safeParse(void 0).success;
      }
      isNullable() {
        return this.safeParse(null).success;
      }
    };
    cuidRegex = /^c[^\s-]{8,}$/i;
    cuid2Regex = /^[0-9a-z]+$/;
    ulidRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
    uuidRegex = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
    nanoidRegex = /^[a-z0-9_-]{21}$/i;
    jwtRegex = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
    durationRegex = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
    emailRegex = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
    _emojiRegex = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
    ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
    ipv4CidrRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
    ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
    ipv6CidrRegex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
    base64Regex = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
    base64urlRegex = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
    dateRegexSource = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`;
    dateRegex = new RegExp(`^${dateRegexSource}$`);
    ZodString = class _ZodString2 extends ZodType {
      _parse(input) {
        if (this._def.coerce) {
          input.data = String(input.data);
        }
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.string) {
          const ctx2 = this._getOrReturnCtx(input);
          addIssueToContext(ctx2, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.string,
            received: ctx2.parsedType
          });
          return INVALID;
        }
        const status = new ParseStatus();
        let ctx = void 0;
        for (const check2 of this._def.checks) {
          if (check2.kind === "min") {
            if (input.data.length < check2.value) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_small,
                minimum: check2.value,
                type: "string",
                inclusive: true,
                exact: false,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "max") {
            if (input.data.length > check2.value) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_big,
                maximum: check2.value,
                type: "string",
                inclusive: true,
                exact: false,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "length") {
            const tooBig = input.data.length > check2.value;
            const tooSmall = input.data.length < check2.value;
            if (tooBig || tooSmall) {
              ctx = this._getOrReturnCtx(input, ctx);
              if (tooBig) {
                addIssueToContext(ctx, {
                  code: ZodIssueCode.too_big,
                  maximum: check2.value,
                  type: "string",
                  inclusive: true,
                  exact: true,
                  message: check2.message
                });
              } else if (tooSmall) {
                addIssueToContext(ctx, {
                  code: ZodIssueCode.too_small,
                  minimum: check2.value,
                  type: "string",
                  inclusive: true,
                  exact: true,
                  message: check2.message
                });
              }
              status.dirty();
            }
          } else if (check2.kind === "email") {
            if (!emailRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "email",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "emoji") {
            if (!emojiRegex) {
              emojiRegex = new RegExp(_emojiRegex, "u");
            }
            if (!emojiRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "emoji",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "uuid") {
            if (!uuidRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "uuid",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "nanoid") {
            if (!nanoidRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "nanoid",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "cuid") {
            if (!cuidRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "cuid",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "cuid2") {
            if (!cuid2Regex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "cuid2",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "ulid") {
            if (!ulidRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "ulid",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "url") {
            try {
              new URL(input.data);
            } catch {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "url",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "regex") {
            check2.regex.lastIndex = 0;
            const testResult = check2.regex.test(input.data);
            if (!testResult) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "regex",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "trim") {
            input.data = input.data.trim();
          } else if (check2.kind === "includes") {
            if (!input.data.includes(check2.value, check2.position)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_string,
                validation: { includes: check2.value, position: check2.position },
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "toLowerCase") {
            input.data = input.data.toLowerCase();
          } else if (check2.kind === "toUpperCase") {
            input.data = input.data.toUpperCase();
          } else if (check2.kind === "startsWith") {
            if (!input.data.startsWith(check2.value)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_string,
                validation: { startsWith: check2.value },
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "endsWith") {
            if (!input.data.endsWith(check2.value)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_string,
                validation: { endsWith: check2.value },
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "datetime") {
            const regex = datetimeRegex(check2);
            if (!regex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_string,
                validation: "datetime",
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "date") {
            const regex = dateRegex;
            if (!regex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_string,
                validation: "date",
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "time") {
            const regex = timeRegex(check2);
            if (!regex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_string,
                validation: "time",
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "duration") {
            if (!durationRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "duration",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "ip") {
            if (!isValidIP(input.data, check2.version)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "ip",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "jwt") {
            if (!isValidJWT(input.data, check2.alg)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "jwt",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "cidr") {
            if (!isValidCidr(input.data, check2.version)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "cidr",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "base64") {
            if (!base64Regex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "base64",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "base64url") {
            if (!base64urlRegex.test(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                validation: "base64url",
                code: ZodIssueCode.invalid_string,
                message: check2.message
              });
              status.dirty();
            }
          } else {
            util.assertNever(check2);
          }
        }
        return { status: status.value, value: input.data };
      }
      _regex(regex, validation, message) {
        return this.refinement((data) => regex.test(data), {
          validation,
          code: ZodIssueCode.invalid_string,
          ...errorUtil.errToObj(message)
        });
      }
      _addCheck(check2) {
        return new _ZodString2({
          ...this._def,
          checks: [...this._def.checks, check2]
        });
      }
      email(message) {
        return this._addCheck({ kind: "email", ...errorUtil.errToObj(message) });
      }
      url(message) {
        return this._addCheck({ kind: "url", ...errorUtil.errToObj(message) });
      }
      emoji(message) {
        return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message) });
      }
      uuid(message) {
        return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message) });
      }
      nanoid(message) {
        return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message) });
      }
      cuid(message) {
        return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message) });
      }
      cuid2(message) {
        return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message) });
      }
      ulid(message) {
        return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message) });
      }
      base64(message) {
        return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message) });
      }
      base64url(message) {
        return this._addCheck({
          kind: "base64url",
          ...errorUtil.errToObj(message)
        });
      }
      jwt(options) {
        return this._addCheck({ kind: "jwt", ...errorUtil.errToObj(options) });
      }
      ip(options) {
        return this._addCheck({ kind: "ip", ...errorUtil.errToObj(options) });
      }
      cidr(options) {
        return this._addCheck({ kind: "cidr", ...errorUtil.errToObj(options) });
      }
      datetime(options) {
        if (typeof options === "string") {
          return this._addCheck({
            kind: "datetime",
            precision: null,
            offset: false,
            local: false,
            message: options
          });
        }
        return this._addCheck({
          kind: "datetime",
          precision: typeof options?.precision === "undefined" ? null : options?.precision,
          offset: options?.offset ?? false,
          local: options?.local ?? false,
          ...errorUtil.errToObj(options?.message)
        });
      }
      date(message) {
        return this._addCheck({ kind: "date", message });
      }
      time(options) {
        if (typeof options === "string") {
          return this._addCheck({
            kind: "time",
            precision: null,
            message: options
          });
        }
        return this._addCheck({
          kind: "time",
          precision: typeof options?.precision === "undefined" ? null : options?.precision,
          ...errorUtil.errToObj(options?.message)
        });
      }
      duration(message) {
        return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message) });
      }
      regex(regex, message) {
        return this._addCheck({
          kind: "regex",
          regex,
          ...errorUtil.errToObj(message)
        });
      }
      includes(value, options) {
        return this._addCheck({
          kind: "includes",
          value,
          position: options?.position,
          ...errorUtil.errToObj(options?.message)
        });
      }
      startsWith(value, message) {
        return this._addCheck({
          kind: "startsWith",
          value,
          ...errorUtil.errToObj(message)
        });
      }
      endsWith(value, message) {
        return this._addCheck({
          kind: "endsWith",
          value,
          ...errorUtil.errToObj(message)
        });
      }
      min(minLength, message) {
        return this._addCheck({
          kind: "min",
          value: minLength,
          ...errorUtil.errToObj(message)
        });
      }
      max(maxLength, message) {
        return this._addCheck({
          kind: "max",
          value: maxLength,
          ...errorUtil.errToObj(message)
        });
      }
      length(len, message) {
        return this._addCheck({
          kind: "length",
          value: len,
          ...errorUtil.errToObj(message)
        });
      }
      /**
       * Equivalent to `.min(1)`
       */
      nonempty(message) {
        return this.min(1, errorUtil.errToObj(message));
      }
      trim() {
        return new _ZodString2({
          ...this._def,
          checks: [...this._def.checks, { kind: "trim" }]
        });
      }
      toLowerCase() {
        return new _ZodString2({
          ...this._def,
          checks: [...this._def.checks, { kind: "toLowerCase" }]
        });
      }
      toUpperCase() {
        return new _ZodString2({
          ...this._def,
          checks: [...this._def.checks, { kind: "toUpperCase" }]
        });
      }
      get isDatetime() {
        return !!this._def.checks.find((ch) => ch.kind === "datetime");
      }
      get isDate() {
        return !!this._def.checks.find((ch) => ch.kind === "date");
      }
      get isTime() {
        return !!this._def.checks.find((ch) => ch.kind === "time");
      }
      get isDuration() {
        return !!this._def.checks.find((ch) => ch.kind === "duration");
      }
      get isEmail() {
        return !!this._def.checks.find((ch) => ch.kind === "email");
      }
      get isURL() {
        return !!this._def.checks.find((ch) => ch.kind === "url");
      }
      get isEmoji() {
        return !!this._def.checks.find((ch) => ch.kind === "emoji");
      }
      get isUUID() {
        return !!this._def.checks.find((ch) => ch.kind === "uuid");
      }
      get isNANOID() {
        return !!this._def.checks.find((ch) => ch.kind === "nanoid");
      }
      get isCUID() {
        return !!this._def.checks.find((ch) => ch.kind === "cuid");
      }
      get isCUID2() {
        return !!this._def.checks.find((ch) => ch.kind === "cuid2");
      }
      get isULID() {
        return !!this._def.checks.find((ch) => ch.kind === "ulid");
      }
      get isIP() {
        return !!this._def.checks.find((ch) => ch.kind === "ip");
      }
      get isCIDR() {
        return !!this._def.checks.find((ch) => ch.kind === "cidr");
      }
      get isBase64() {
        return !!this._def.checks.find((ch) => ch.kind === "base64");
      }
      get isBase64url() {
        return !!this._def.checks.find((ch) => ch.kind === "base64url");
      }
      get minLength() {
        let min = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "min") {
            if (min === null || ch.value > min)
              min = ch.value;
          }
        }
        return min;
      }
      get maxLength() {
        let max = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "max") {
            if (max === null || ch.value < max)
              max = ch.value;
          }
        }
        return max;
      }
    };
    ZodString.create = (params) => {
      return new ZodString({
        checks: [],
        typeName: ZodFirstPartyTypeKind.ZodString,
        coerce: params?.coerce ?? false,
        ...processCreateParams(params)
      });
    };
    ZodNumber = class _ZodNumber extends ZodType {
      constructor() {
        super(...arguments);
        this.min = this.gte;
        this.max = this.lte;
        this.step = this.multipleOf;
      }
      _parse(input) {
        if (this._def.coerce) {
          input.data = Number(input.data);
        }
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.number) {
          const ctx2 = this._getOrReturnCtx(input);
          addIssueToContext(ctx2, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.number,
            received: ctx2.parsedType
          });
          return INVALID;
        }
        let ctx = void 0;
        const status = new ParseStatus();
        for (const check2 of this._def.checks) {
          if (check2.kind === "int") {
            if (!util.isInteger(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.invalid_type,
                expected: "integer",
                received: "float",
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "min") {
            const tooSmall = check2.inclusive ? input.data < check2.value : input.data <= check2.value;
            if (tooSmall) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_small,
                minimum: check2.value,
                type: "number",
                inclusive: check2.inclusive,
                exact: false,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "max") {
            const tooBig = check2.inclusive ? input.data > check2.value : input.data >= check2.value;
            if (tooBig) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_big,
                maximum: check2.value,
                type: "number",
                inclusive: check2.inclusive,
                exact: false,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "multipleOf") {
            if (floatSafeRemainder(input.data, check2.value) !== 0) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.not_multiple_of,
                multipleOf: check2.value,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "finite") {
            if (!Number.isFinite(input.data)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.not_finite,
                message: check2.message
              });
              status.dirty();
            }
          } else {
            util.assertNever(check2);
          }
        }
        return { status: status.value, value: input.data };
      }
      gte(value, message) {
        return this.setLimit("min", value, true, errorUtil.toString(message));
      }
      gt(value, message) {
        return this.setLimit("min", value, false, errorUtil.toString(message));
      }
      lte(value, message) {
        return this.setLimit("max", value, true, errorUtil.toString(message));
      }
      lt(value, message) {
        return this.setLimit("max", value, false, errorUtil.toString(message));
      }
      setLimit(kind, value, inclusive, message) {
        return new _ZodNumber({
          ...this._def,
          checks: [
            ...this._def.checks,
            {
              kind,
              value,
              inclusive,
              message: errorUtil.toString(message)
            }
          ]
        });
      }
      _addCheck(check2) {
        return new _ZodNumber({
          ...this._def,
          checks: [...this._def.checks, check2]
        });
      }
      int(message) {
        return this._addCheck({
          kind: "int",
          message: errorUtil.toString(message)
        });
      }
      positive(message) {
        return this._addCheck({
          kind: "min",
          value: 0,
          inclusive: false,
          message: errorUtil.toString(message)
        });
      }
      negative(message) {
        return this._addCheck({
          kind: "max",
          value: 0,
          inclusive: false,
          message: errorUtil.toString(message)
        });
      }
      nonpositive(message) {
        return this._addCheck({
          kind: "max",
          value: 0,
          inclusive: true,
          message: errorUtil.toString(message)
        });
      }
      nonnegative(message) {
        return this._addCheck({
          kind: "min",
          value: 0,
          inclusive: true,
          message: errorUtil.toString(message)
        });
      }
      multipleOf(value, message) {
        return this._addCheck({
          kind: "multipleOf",
          value,
          message: errorUtil.toString(message)
        });
      }
      finite(message) {
        return this._addCheck({
          kind: "finite",
          message: errorUtil.toString(message)
        });
      }
      safe(message) {
        return this._addCheck({
          kind: "min",
          inclusive: true,
          value: Number.MIN_SAFE_INTEGER,
          message: errorUtil.toString(message)
        })._addCheck({
          kind: "max",
          inclusive: true,
          value: Number.MAX_SAFE_INTEGER,
          message: errorUtil.toString(message)
        });
      }
      get minValue() {
        let min = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "min") {
            if (min === null || ch.value > min)
              min = ch.value;
          }
        }
        return min;
      }
      get maxValue() {
        let max = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "max") {
            if (max === null || ch.value < max)
              max = ch.value;
          }
        }
        return max;
      }
      get isInt() {
        return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util.isInteger(ch.value));
      }
      get isFinite() {
        let max = null;
        let min = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "finite" || ch.kind === "int" || ch.kind === "multipleOf") {
            return true;
          } else if (ch.kind === "min") {
            if (min === null || ch.value > min)
              min = ch.value;
          } else if (ch.kind === "max") {
            if (max === null || ch.value < max)
              max = ch.value;
          }
        }
        return Number.isFinite(min) && Number.isFinite(max);
      }
    };
    ZodNumber.create = (params) => {
      return new ZodNumber({
        checks: [],
        typeName: ZodFirstPartyTypeKind.ZodNumber,
        coerce: params?.coerce || false,
        ...processCreateParams(params)
      });
    };
    ZodBigInt = class _ZodBigInt extends ZodType {
      constructor() {
        super(...arguments);
        this.min = this.gte;
        this.max = this.lte;
      }
      _parse(input) {
        if (this._def.coerce) {
          try {
            input.data = BigInt(input.data);
          } catch {
            return this._getInvalidInput(input);
          }
        }
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.bigint) {
          return this._getInvalidInput(input);
        }
        let ctx = void 0;
        const status = new ParseStatus();
        for (const check2 of this._def.checks) {
          if (check2.kind === "min") {
            const tooSmall = check2.inclusive ? input.data < check2.value : input.data <= check2.value;
            if (tooSmall) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_small,
                type: "bigint",
                minimum: check2.value,
                inclusive: check2.inclusive,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "max") {
            const tooBig = check2.inclusive ? input.data > check2.value : input.data >= check2.value;
            if (tooBig) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_big,
                type: "bigint",
                maximum: check2.value,
                inclusive: check2.inclusive,
                message: check2.message
              });
              status.dirty();
            }
          } else if (check2.kind === "multipleOf") {
            if (input.data % check2.value !== BigInt(0)) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.not_multiple_of,
                multipleOf: check2.value,
                message: check2.message
              });
              status.dirty();
            }
          } else {
            util.assertNever(check2);
          }
        }
        return { status: status.value, value: input.data };
      }
      _getInvalidInput(input) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.bigint,
          received: ctx.parsedType
        });
        return INVALID;
      }
      gte(value, message) {
        return this.setLimit("min", value, true, errorUtil.toString(message));
      }
      gt(value, message) {
        return this.setLimit("min", value, false, errorUtil.toString(message));
      }
      lte(value, message) {
        return this.setLimit("max", value, true, errorUtil.toString(message));
      }
      lt(value, message) {
        return this.setLimit("max", value, false, errorUtil.toString(message));
      }
      setLimit(kind, value, inclusive, message) {
        return new _ZodBigInt({
          ...this._def,
          checks: [
            ...this._def.checks,
            {
              kind,
              value,
              inclusive,
              message: errorUtil.toString(message)
            }
          ]
        });
      }
      _addCheck(check2) {
        return new _ZodBigInt({
          ...this._def,
          checks: [...this._def.checks, check2]
        });
      }
      positive(message) {
        return this._addCheck({
          kind: "min",
          value: BigInt(0),
          inclusive: false,
          message: errorUtil.toString(message)
        });
      }
      negative(message) {
        return this._addCheck({
          kind: "max",
          value: BigInt(0),
          inclusive: false,
          message: errorUtil.toString(message)
        });
      }
      nonpositive(message) {
        return this._addCheck({
          kind: "max",
          value: BigInt(0),
          inclusive: true,
          message: errorUtil.toString(message)
        });
      }
      nonnegative(message) {
        return this._addCheck({
          kind: "min",
          value: BigInt(0),
          inclusive: true,
          message: errorUtil.toString(message)
        });
      }
      multipleOf(value, message) {
        return this._addCheck({
          kind: "multipleOf",
          value,
          message: errorUtil.toString(message)
        });
      }
      get minValue() {
        let min = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "min") {
            if (min === null || ch.value > min)
              min = ch.value;
          }
        }
        return min;
      }
      get maxValue() {
        let max = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "max") {
            if (max === null || ch.value < max)
              max = ch.value;
          }
        }
        return max;
      }
    };
    ZodBigInt.create = (params) => {
      return new ZodBigInt({
        checks: [],
        typeName: ZodFirstPartyTypeKind.ZodBigInt,
        coerce: params?.coerce ?? false,
        ...processCreateParams(params)
      });
    };
    ZodBoolean = class extends ZodType {
      _parse(input) {
        if (this._def.coerce) {
          input.data = Boolean(input.data);
        }
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.boolean) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.boolean,
            received: ctx.parsedType
          });
          return INVALID;
        }
        return OK(input.data);
      }
    };
    ZodBoolean.create = (params) => {
      return new ZodBoolean({
        typeName: ZodFirstPartyTypeKind.ZodBoolean,
        coerce: params?.coerce || false,
        ...processCreateParams(params)
      });
    };
    ZodDate = class _ZodDate extends ZodType {
      _parse(input) {
        if (this._def.coerce) {
          input.data = new Date(input.data);
        }
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.date) {
          const ctx2 = this._getOrReturnCtx(input);
          addIssueToContext(ctx2, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.date,
            received: ctx2.parsedType
          });
          return INVALID;
        }
        if (Number.isNaN(input.data.getTime())) {
          const ctx2 = this._getOrReturnCtx(input);
          addIssueToContext(ctx2, {
            code: ZodIssueCode.invalid_date
          });
          return INVALID;
        }
        const status = new ParseStatus();
        let ctx = void 0;
        for (const check2 of this._def.checks) {
          if (check2.kind === "min") {
            if (input.data.getTime() < check2.value) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_small,
                message: check2.message,
                inclusive: true,
                exact: false,
                minimum: check2.value,
                type: "date"
              });
              status.dirty();
            }
          } else if (check2.kind === "max") {
            if (input.data.getTime() > check2.value) {
              ctx = this._getOrReturnCtx(input, ctx);
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_big,
                message: check2.message,
                inclusive: true,
                exact: false,
                maximum: check2.value,
                type: "date"
              });
              status.dirty();
            }
          } else {
            util.assertNever(check2);
          }
        }
        return {
          status: status.value,
          value: new Date(input.data.getTime())
        };
      }
      _addCheck(check2) {
        return new _ZodDate({
          ...this._def,
          checks: [...this._def.checks, check2]
        });
      }
      min(minDate, message) {
        return this._addCheck({
          kind: "min",
          value: minDate.getTime(),
          message: errorUtil.toString(message)
        });
      }
      max(maxDate, message) {
        return this._addCheck({
          kind: "max",
          value: maxDate.getTime(),
          message: errorUtil.toString(message)
        });
      }
      get minDate() {
        let min = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "min") {
            if (min === null || ch.value > min)
              min = ch.value;
          }
        }
        return min != null ? new Date(min) : null;
      }
      get maxDate() {
        let max = null;
        for (const ch of this._def.checks) {
          if (ch.kind === "max") {
            if (max === null || ch.value < max)
              max = ch.value;
          }
        }
        return max != null ? new Date(max) : null;
      }
    };
    ZodDate.create = (params) => {
      return new ZodDate({
        checks: [],
        coerce: params?.coerce || false,
        typeName: ZodFirstPartyTypeKind.ZodDate,
        ...processCreateParams(params)
      });
    };
    ZodSymbol = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.symbol) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.symbol,
            received: ctx.parsedType
          });
          return INVALID;
        }
        return OK(input.data);
      }
    };
    ZodSymbol.create = (params) => {
      return new ZodSymbol({
        typeName: ZodFirstPartyTypeKind.ZodSymbol,
        ...processCreateParams(params)
      });
    };
    ZodUndefined = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.undefined) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.undefined,
            received: ctx.parsedType
          });
          return INVALID;
        }
        return OK(input.data);
      }
    };
    ZodUndefined.create = (params) => {
      return new ZodUndefined({
        typeName: ZodFirstPartyTypeKind.ZodUndefined,
        ...processCreateParams(params)
      });
    };
    ZodNull = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.null) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.null,
            received: ctx.parsedType
          });
          return INVALID;
        }
        return OK(input.data);
      }
    };
    ZodNull.create = (params) => {
      return new ZodNull({
        typeName: ZodFirstPartyTypeKind.ZodNull,
        ...processCreateParams(params)
      });
    };
    ZodAny = class extends ZodType {
      constructor() {
        super(...arguments);
        this._any = true;
      }
      _parse(input) {
        return OK(input.data);
      }
    };
    ZodAny.create = (params) => {
      return new ZodAny({
        typeName: ZodFirstPartyTypeKind.ZodAny,
        ...processCreateParams(params)
      });
    };
    ZodUnknown = class extends ZodType {
      constructor() {
        super(...arguments);
        this._unknown = true;
      }
      _parse(input) {
        return OK(input.data);
      }
    };
    ZodUnknown.create = (params) => {
      return new ZodUnknown({
        typeName: ZodFirstPartyTypeKind.ZodUnknown,
        ...processCreateParams(params)
      });
    };
    ZodNever = class extends ZodType {
      _parse(input) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.never,
          received: ctx.parsedType
        });
        return INVALID;
      }
    };
    ZodNever.create = (params) => {
      return new ZodNever({
        typeName: ZodFirstPartyTypeKind.ZodNever,
        ...processCreateParams(params)
      });
    };
    ZodVoid = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.undefined) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.void,
            received: ctx.parsedType
          });
          return INVALID;
        }
        return OK(input.data);
      }
    };
    ZodVoid.create = (params) => {
      return new ZodVoid({
        typeName: ZodFirstPartyTypeKind.ZodVoid,
        ...processCreateParams(params)
      });
    };
    ZodArray = class _ZodArray extends ZodType {
      _parse(input) {
        const { ctx, status } = this._processInputParams(input);
        const def = this._def;
        if (ctx.parsedType !== ZodParsedType.array) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.array,
            received: ctx.parsedType
          });
          return INVALID;
        }
        if (def.exactLength !== null) {
          const tooBig = ctx.data.length > def.exactLength.value;
          const tooSmall = ctx.data.length < def.exactLength.value;
          if (tooBig || tooSmall) {
            addIssueToContext(ctx, {
              code: tooBig ? ZodIssueCode.too_big : ZodIssueCode.too_small,
              minimum: tooSmall ? def.exactLength.value : void 0,
              maximum: tooBig ? def.exactLength.value : void 0,
              type: "array",
              inclusive: true,
              exact: true,
              message: def.exactLength.message
            });
            status.dirty();
          }
        }
        if (def.minLength !== null) {
          if (ctx.data.length < def.minLength.value) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: def.minLength.value,
              type: "array",
              inclusive: true,
              exact: false,
              message: def.minLength.message
            });
            status.dirty();
          }
        }
        if (def.maxLength !== null) {
          if (ctx.data.length > def.maxLength.value) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: def.maxLength.value,
              type: "array",
              inclusive: true,
              exact: false,
              message: def.maxLength.message
            });
            status.dirty();
          }
        }
        if (ctx.common.async) {
          return Promise.all([...ctx.data].map((item, i) => {
            return def.type._parseAsync(new ParseInputLazyPath(ctx, item, ctx.path, i));
          })).then((result2) => {
            return ParseStatus.mergeArray(status, result2);
          });
        }
        const result = [...ctx.data].map((item, i) => {
          return def.type._parseSync(new ParseInputLazyPath(ctx, item, ctx.path, i));
        });
        return ParseStatus.mergeArray(status, result);
      }
      get element() {
        return this._def.type;
      }
      min(minLength, message) {
        return new _ZodArray({
          ...this._def,
          minLength: { value: minLength, message: errorUtil.toString(message) }
        });
      }
      max(maxLength, message) {
        return new _ZodArray({
          ...this._def,
          maxLength: { value: maxLength, message: errorUtil.toString(message) }
        });
      }
      length(len, message) {
        return new _ZodArray({
          ...this._def,
          exactLength: { value: len, message: errorUtil.toString(message) }
        });
      }
      nonempty(message) {
        return this.min(1, message);
      }
    };
    ZodArray.create = (schema, params) => {
      return new ZodArray({
        type: schema,
        minLength: null,
        maxLength: null,
        exactLength: null,
        typeName: ZodFirstPartyTypeKind.ZodArray,
        ...processCreateParams(params)
      });
    };
    ZodObject = class _ZodObject extends ZodType {
      constructor() {
        super(...arguments);
        this._cached = null;
        this.nonstrict = this.passthrough;
        this.augment = this.extend;
      }
      _getCached() {
        if (this._cached !== null)
          return this._cached;
        const shape = this._def.shape();
        const keys = util.objectKeys(shape);
        this._cached = { shape, keys };
        return this._cached;
      }
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.object) {
          const ctx2 = this._getOrReturnCtx(input);
          addIssueToContext(ctx2, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.object,
            received: ctx2.parsedType
          });
          return INVALID;
        }
        const { status, ctx } = this._processInputParams(input);
        const { shape, keys: shapeKeys } = this._getCached();
        const extraKeys = [];
        if (!(this._def.catchall instanceof ZodNever && this._def.unknownKeys === "strip")) {
          for (const key in ctx.data) {
            if (!shapeKeys.includes(key)) {
              extraKeys.push(key);
            }
          }
        }
        const pairs = [];
        for (const key of shapeKeys) {
          const keyValidator = shape[key];
          const value = ctx.data[key];
          pairs.push({
            key: { status: "valid", value: key },
            value: keyValidator._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
            alwaysSet: key in ctx.data
          });
        }
        if (this._def.catchall instanceof ZodNever) {
          const unknownKeys = this._def.unknownKeys;
          if (unknownKeys === "passthrough") {
            for (const key of extraKeys) {
              pairs.push({
                key: { status: "valid", value: key },
                value: { status: "valid", value: ctx.data[key] }
              });
            }
          } else if (unknownKeys === "strict") {
            if (extraKeys.length > 0) {
              addIssueToContext(ctx, {
                code: ZodIssueCode.unrecognized_keys,
                keys: extraKeys
              });
              status.dirty();
            }
          } else if (unknownKeys === "strip") {
          } else {
            throw new Error(`Internal ZodObject error: invalid unknownKeys value.`);
          }
        } else {
          const catchall = this._def.catchall;
          for (const key of extraKeys) {
            const value = ctx.data[key];
            pairs.push({
              key: { status: "valid", value: key },
              value: catchall._parse(
                new ParseInputLazyPath(ctx, value, ctx.path, key)
                //, ctx.child(key), value, getParsedType(value)
              ),
              alwaysSet: key in ctx.data
            });
          }
        }
        if (ctx.common.async) {
          return Promise.resolve().then(async () => {
            const syncPairs = [];
            for (const pair of pairs) {
              const key = await pair.key;
              const value = await pair.value;
              syncPairs.push({
                key,
                value,
                alwaysSet: pair.alwaysSet
              });
            }
            return syncPairs;
          }).then((syncPairs) => {
            return ParseStatus.mergeObjectSync(status, syncPairs);
          });
        } else {
          return ParseStatus.mergeObjectSync(status, pairs);
        }
      }
      get shape() {
        return this._def.shape();
      }
      strict(message) {
        errorUtil.errToObj;
        return new _ZodObject({
          ...this._def,
          unknownKeys: "strict",
          ...message !== void 0 ? {
            errorMap: (issue2, ctx) => {
              const defaultError = this._def.errorMap?.(issue2, ctx).message ?? ctx.defaultError;
              if (issue2.code === "unrecognized_keys")
                return {
                  message: errorUtil.errToObj(message).message ?? defaultError
                };
              return {
                message: defaultError
              };
            }
          } : {}
        });
      }
      strip() {
        return new _ZodObject({
          ...this._def,
          unknownKeys: "strip"
        });
      }
      passthrough() {
        return new _ZodObject({
          ...this._def,
          unknownKeys: "passthrough"
        });
      }
      // const AugmentFactory =
      //   <Def extends ZodObjectDef>(def: Def) =>
      //   <Augmentation extends ZodRawShape>(
      //     augmentation: Augmentation
      //   ): ZodObject<
      //     extendShape<ReturnType<Def["shape"]>, Augmentation>,
      //     Def["unknownKeys"],
      //     Def["catchall"]
      //   > => {
      //     return new ZodObject({
      //       ...def,
      //       shape: () => ({
      //         ...def.shape(),
      //         ...augmentation,
      //       }),
      //     }) as any;
      //   };
      extend(augmentation) {
        return new _ZodObject({
          ...this._def,
          shape: () => ({
            ...this._def.shape(),
            ...augmentation
          })
        });
      }
      /**
       * Prior to zod@1.0.12 there was a bug in the
       * inferred type of merged objects. Please
       * upgrade if you are experiencing issues.
       */
      merge(merging) {
        const merged = new _ZodObject({
          unknownKeys: merging._def.unknownKeys,
          catchall: merging._def.catchall,
          shape: () => ({
            ...this._def.shape(),
            ...merging._def.shape()
          }),
          typeName: ZodFirstPartyTypeKind.ZodObject
        });
        return merged;
      }
      // merge<
      //   Incoming extends AnyZodObject,
      //   Augmentation extends Incoming["shape"],
      //   NewOutput extends {
      //     [k in keyof Augmentation | keyof Output]: k extends keyof Augmentation
      //       ? Augmentation[k]["_output"]
      //       : k extends keyof Output
      //       ? Output[k]
      //       : never;
      //   },
      //   NewInput extends {
      //     [k in keyof Augmentation | keyof Input]: k extends keyof Augmentation
      //       ? Augmentation[k]["_input"]
      //       : k extends keyof Input
      //       ? Input[k]
      //       : never;
      //   }
      // >(
      //   merging: Incoming
      // ): ZodObject<
      //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
      //   Incoming["_def"]["unknownKeys"],
      //   Incoming["_def"]["catchall"],
      //   NewOutput,
      //   NewInput
      // > {
      //   const merged: any = new ZodObject({
      //     unknownKeys: merging._def.unknownKeys,
      //     catchall: merging._def.catchall,
      //     shape: () =>
      //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
      //     typeName: ZodFirstPartyTypeKind.ZodObject,
      //   }) as any;
      //   return merged;
      // }
      setKey(key, schema) {
        return this.augment({ [key]: schema });
      }
      // merge<Incoming extends AnyZodObject>(
      //   merging: Incoming
      // ): //ZodObject<T & Incoming["_shape"], UnknownKeys, Catchall> = (merging) => {
      // ZodObject<
      //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
      //   Incoming["_def"]["unknownKeys"],
      //   Incoming["_def"]["catchall"]
      // > {
      //   // const mergedShape = objectUtil.mergeShapes(
      //   //   this._def.shape(),
      //   //   merging._def.shape()
      //   // );
      //   const merged: any = new ZodObject({
      //     unknownKeys: merging._def.unknownKeys,
      //     catchall: merging._def.catchall,
      //     shape: () =>
      //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
      //     typeName: ZodFirstPartyTypeKind.ZodObject,
      //   }) as any;
      //   return merged;
      // }
      catchall(index) {
        return new _ZodObject({
          ...this._def,
          catchall: index
        });
      }
      pick(mask) {
        const shape = {};
        for (const key of util.objectKeys(mask)) {
          if (mask[key] && this.shape[key]) {
            shape[key] = this.shape[key];
          }
        }
        return new _ZodObject({
          ...this._def,
          shape: () => shape
        });
      }
      omit(mask) {
        const shape = {};
        for (const key of util.objectKeys(this.shape)) {
          if (!mask[key]) {
            shape[key] = this.shape[key];
          }
        }
        return new _ZodObject({
          ...this._def,
          shape: () => shape
        });
      }
      /**
       * @deprecated
       */
      deepPartial() {
        return deepPartialify(this);
      }
      partial(mask) {
        const newShape = {};
        for (const key of util.objectKeys(this.shape)) {
          const fieldSchema = this.shape[key];
          if (mask && !mask[key]) {
            newShape[key] = fieldSchema;
          } else {
            newShape[key] = fieldSchema.optional();
          }
        }
        return new _ZodObject({
          ...this._def,
          shape: () => newShape
        });
      }
      required(mask) {
        const newShape = {};
        for (const key of util.objectKeys(this.shape)) {
          if (mask && !mask[key]) {
            newShape[key] = this.shape[key];
          } else {
            const fieldSchema = this.shape[key];
            let newField = fieldSchema;
            while (newField instanceof ZodOptional) {
              newField = newField._def.innerType;
            }
            newShape[key] = newField;
          }
        }
        return new _ZodObject({
          ...this._def,
          shape: () => newShape
        });
      }
      keyof() {
        return createZodEnum(util.objectKeys(this.shape));
      }
    };
    ZodObject.create = (shape, params) => {
      return new ZodObject({
        shape: () => shape,
        unknownKeys: "strip",
        catchall: ZodNever.create(),
        typeName: ZodFirstPartyTypeKind.ZodObject,
        ...processCreateParams(params)
      });
    };
    ZodObject.strictCreate = (shape, params) => {
      return new ZodObject({
        shape: () => shape,
        unknownKeys: "strict",
        catchall: ZodNever.create(),
        typeName: ZodFirstPartyTypeKind.ZodObject,
        ...processCreateParams(params)
      });
    };
    ZodObject.lazycreate = (shape, params) => {
      return new ZodObject({
        shape,
        unknownKeys: "strip",
        catchall: ZodNever.create(),
        typeName: ZodFirstPartyTypeKind.ZodObject,
        ...processCreateParams(params)
      });
    };
    ZodUnion = class extends ZodType {
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        const options = this._def.options;
        function handleResults(results) {
          for (const result of results) {
            if (result.result.status === "valid") {
              return result.result;
            }
          }
          for (const result of results) {
            if (result.result.status === "dirty") {
              ctx.common.issues.push(...result.ctx.common.issues);
              return result.result;
            }
          }
          const unionErrors = results.map((result) => new ZodError(result.ctx.common.issues));
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_union,
            unionErrors
          });
          return INVALID;
        }
        if (ctx.common.async) {
          return Promise.all(options.map(async (option) => {
            const childCtx = {
              ...ctx,
              common: {
                ...ctx.common,
                issues: []
              },
              parent: null
            };
            return {
              result: await option._parseAsync({
                data: ctx.data,
                path: ctx.path,
                parent: childCtx
              }),
              ctx: childCtx
            };
          })).then(handleResults);
        } else {
          let dirty = void 0;
          const issues = [];
          for (const option of options) {
            const childCtx = {
              ...ctx,
              common: {
                ...ctx.common,
                issues: []
              },
              parent: null
            };
            const result = option._parseSync({
              data: ctx.data,
              path: ctx.path,
              parent: childCtx
            });
            if (result.status === "valid") {
              return result;
            } else if (result.status === "dirty" && !dirty) {
              dirty = { result, ctx: childCtx };
            }
            if (childCtx.common.issues.length) {
              issues.push(childCtx.common.issues);
            }
          }
          if (dirty) {
            ctx.common.issues.push(...dirty.ctx.common.issues);
            return dirty.result;
          }
          const unionErrors = issues.map((issues2) => new ZodError(issues2));
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_union,
            unionErrors
          });
          return INVALID;
        }
      }
      get options() {
        return this._def.options;
      }
    };
    ZodUnion.create = (types, params) => {
      return new ZodUnion({
        options: types,
        typeName: ZodFirstPartyTypeKind.ZodUnion,
        ...processCreateParams(params)
      });
    };
    getDiscriminator = (type) => {
      if (type instanceof ZodLazy) {
        return getDiscriminator(type.schema);
      } else if (type instanceof ZodEffects) {
        return getDiscriminator(type.innerType());
      } else if (type instanceof ZodLiteral) {
        return [type.value];
      } else if (type instanceof ZodEnum) {
        return type.options;
      } else if (type instanceof ZodNativeEnum) {
        return util.objectValues(type.enum);
      } else if (type instanceof ZodDefault) {
        return getDiscriminator(type._def.innerType);
      } else if (type instanceof ZodUndefined) {
        return [void 0];
      } else if (type instanceof ZodNull) {
        return [null];
      } else if (type instanceof ZodOptional) {
        return [void 0, ...getDiscriminator(type.unwrap())];
      } else if (type instanceof ZodNullable) {
        return [null, ...getDiscriminator(type.unwrap())];
      } else if (type instanceof ZodBranded) {
        return getDiscriminator(type.unwrap());
      } else if (type instanceof ZodReadonly) {
        return getDiscriminator(type.unwrap());
      } else if (type instanceof ZodCatch) {
        return getDiscriminator(type._def.innerType);
      } else {
        return [];
      }
    };
    ZodDiscriminatedUnion = class _ZodDiscriminatedUnion extends ZodType {
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.object) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.object,
            received: ctx.parsedType
          });
          return INVALID;
        }
        const discriminator = this.discriminator;
        const discriminatorValue = ctx.data[discriminator];
        const option = this.optionsMap.get(discriminatorValue);
        if (!option) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_union_discriminator,
            options: Array.from(this.optionsMap.keys()),
            path: [discriminator]
          });
          return INVALID;
        }
        if (ctx.common.async) {
          return option._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          });
        } else {
          return option._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          });
        }
      }
      get discriminator() {
        return this._def.discriminator;
      }
      get options() {
        return this._def.options;
      }
      get optionsMap() {
        return this._def.optionsMap;
      }
      /**
       * The constructor of the discriminated union schema. Its behaviour is very similar to that of the normal z.union() constructor.
       * However, it only allows a union of objects, all of which need to share a discriminator property. This property must
       * have a different value for each object in the union.
       * @param discriminator the name of the discriminator property
       * @param types an array of object schemas
       * @param params
       */
      static create(discriminator, options, params) {
        const optionsMap = /* @__PURE__ */ new Map();
        for (const type of options) {
          const discriminatorValues = getDiscriminator(type.shape[discriminator]);
          if (!discriminatorValues.length) {
            throw new Error(`A discriminator value for key \`${discriminator}\` could not be extracted from all schema options`);
          }
          for (const value of discriminatorValues) {
            if (optionsMap.has(value)) {
              throw new Error(`Discriminator property ${String(discriminator)} has duplicate value ${String(value)}`);
            }
            optionsMap.set(value, type);
          }
        }
        return new _ZodDiscriminatedUnion({
          typeName: ZodFirstPartyTypeKind.ZodDiscriminatedUnion,
          discriminator,
          options,
          optionsMap,
          ...processCreateParams(params)
        });
      }
    };
    ZodIntersection = class extends ZodType {
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        const handleParsed = (parsedLeft, parsedRight) => {
          if (isAborted(parsedLeft) || isAborted(parsedRight)) {
            return INVALID;
          }
          const merged = mergeValues(parsedLeft.value, parsedRight.value);
          if (!merged.valid) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_intersection_types
            });
            return INVALID;
          }
          if (isDirty(parsedLeft) || isDirty(parsedRight)) {
            status.dirty();
          }
          return { status: status.value, value: merged.data };
        };
        if (ctx.common.async) {
          return Promise.all([
            this._def.left._parseAsync({
              data: ctx.data,
              path: ctx.path,
              parent: ctx
            }),
            this._def.right._parseAsync({
              data: ctx.data,
              path: ctx.path,
              parent: ctx
            })
          ]).then(([left, right]) => handleParsed(left, right));
        } else {
          return handleParsed(this._def.left._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          }), this._def.right._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          }));
        }
      }
    };
    ZodIntersection.create = (left, right, params) => {
      return new ZodIntersection({
        left,
        right,
        typeName: ZodFirstPartyTypeKind.ZodIntersection,
        ...processCreateParams(params)
      });
    };
    ZodTuple = class _ZodTuple extends ZodType {
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.array) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.array,
            received: ctx.parsedType
          });
          return INVALID;
        }
        if (ctx.data.length < this._def.items.length) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: this._def.items.length,
            inclusive: true,
            exact: false,
            type: "array"
          });
          return INVALID;
        }
        const rest = this._def.rest;
        if (!rest && ctx.data.length > this._def.items.length) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: this._def.items.length,
            inclusive: true,
            exact: false,
            type: "array"
          });
          status.dirty();
        }
        const items = [...ctx.data].map((item, itemIndex) => {
          const schema = this._def.items[itemIndex] || this._def.rest;
          if (!schema)
            return null;
          return schema._parse(new ParseInputLazyPath(ctx, item, ctx.path, itemIndex));
        }).filter((x) => !!x);
        if (ctx.common.async) {
          return Promise.all(items).then((results) => {
            return ParseStatus.mergeArray(status, results);
          });
        } else {
          return ParseStatus.mergeArray(status, items);
        }
      }
      get items() {
        return this._def.items;
      }
      rest(rest) {
        return new _ZodTuple({
          ...this._def,
          rest
        });
      }
    };
    ZodTuple.create = (schemas, params) => {
      if (!Array.isArray(schemas)) {
        throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
      }
      return new ZodTuple({
        items: schemas,
        typeName: ZodFirstPartyTypeKind.ZodTuple,
        rest: null,
        ...processCreateParams(params)
      });
    };
    ZodRecord = class _ZodRecord extends ZodType {
      get keySchema() {
        return this._def.keyType;
      }
      get valueSchema() {
        return this._def.valueType;
      }
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.object) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.object,
            received: ctx.parsedType
          });
          return INVALID;
        }
        const pairs = [];
        const keyType = this._def.keyType;
        const valueType = this._def.valueType;
        for (const key in ctx.data) {
          pairs.push({
            key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, key)),
            value: valueType._parse(new ParseInputLazyPath(ctx, ctx.data[key], ctx.path, key)),
            alwaysSet: key in ctx.data
          });
        }
        if (ctx.common.async) {
          return ParseStatus.mergeObjectAsync(status, pairs);
        } else {
          return ParseStatus.mergeObjectSync(status, pairs);
        }
      }
      get element() {
        return this._def.valueType;
      }
      static create(first, second, third) {
        if (second instanceof ZodType) {
          return new _ZodRecord({
            keyType: first,
            valueType: second,
            typeName: ZodFirstPartyTypeKind.ZodRecord,
            ...processCreateParams(third)
          });
        }
        return new _ZodRecord({
          keyType: ZodString.create(),
          valueType: first,
          typeName: ZodFirstPartyTypeKind.ZodRecord,
          ...processCreateParams(second)
        });
      }
    };
    ZodMap = class extends ZodType {
      get keySchema() {
        return this._def.keyType;
      }
      get valueSchema() {
        return this._def.valueType;
      }
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.map) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.map,
            received: ctx.parsedType
          });
          return INVALID;
        }
        const keyType = this._def.keyType;
        const valueType = this._def.valueType;
        const pairs = [...ctx.data.entries()].map(([key, value], index) => {
          return {
            key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, [index, "key"])),
            value: valueType._parse(new ParseInputLazyPath(ctx, value, ctx.path, [index, "value"]))
          };
        });
        if (ctx.common.async) {
          const finalMap = /* @__PURE__ */ new Map();
          return Promise.resolve().then(async () => {
            for (const pair of pairs) {
              const key = await pair.key;
              const value = await pair.value;
              if (key.status === "aborted" || value.status === "aborted") {
                return INVALID;
              }
              if (key.status === "dirty" || value.status === "dirty") {
                status.dirty();
              }
              finalMap.set(key.value, value.value);
            }
            return { status: status.value, value: finalMap };
          });
        } else {
          const finalMap = /* @__PURE__ */ new Map();
          for (const pair of pairs) {
            const key = pair.key;
            const value = pair.value;
            if (key.status === "aborted" || value.status === "aborted") {
              return INVALID;
            }
            if (key.status === "dirty" || value.status === "dirty") {
              status.dirty();
            }
            finalMap.set(key.value, value.value);
          }
          return { status: status.value, value: finalMap };
        }
      }
    };
    ZodMap.create = (keyType, valueType, params) => {
      return new ZodMap({
        valueType,
        keyType,
        typeName: ZodFirstPartyTypeKind.ZodMap,
        ...processCreateParams(params)
      });
    };
    ZodSet = class _ZodSet extends ZodType {
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.set) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.set,
            received: ctx.parsedType
          });
          return INVALID;
        }
        const def = this._def;
        if (def.minSize !== null) {
          if (ctx.data.size < def.minSize.value) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: def.minSize.value,
              type: "set",
              inclusive: true,
              exact: false,
              message: def.minSize.message
            });
            status.dirty();
          }
        }
        if (def.maxSize !== null) {
          if (ctx.data.size > def.maxSize.value) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: def.maxSize.value,
              type: "set",
              inclusive: true,
              exact: false,
              message: def.maxSize.message
            });
            status.dirty();
          }
        }
        const valueType = this._def.valueType;
        function finalizeSet(elements2) {
          const parsedSet = /* @__PURE__ */ new Set();
          for (const element of elements2) {
            if (element.status === "aborted")
              return INVALID;
            if (element.status === "dirty")
              status.dirty();
            parsedSet.add(element.value);
          }
          return { status: status.value, value: parsedSet };
        }
        const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
        if (ctx.common.async) {
          return Promise.all(elements).then((elements2) => finalizeSet(elements2));
        } else {
          return finalizeSet(elements);
        }
      }
      min(minSize, message) {
        return new _ZodSet({
          ...this._def,
          minSize: { value: minSize, message: errorUtil.toString(message) }
        });
      }
      max(maxSize, message) {
        return new _ZodSet({
          ...this._def,
          maxSize: { value: maxSize, message: errorUtil.toString(message) }
        });
      }
      size(size, message) {
        return this.min(size, message).max(size, message);
      }
      nonempty(message) {
        return this.min(1, message);
      }
    };
    ZodSet.create = (valueType, params) => {
      return new ZodSet({
        valueType,
        minSize: null,
        maxSize: null,
        typeName: ZodFirstPartyTypeKind.ZodSet,
        ...processCreateParams(params)
      });
    };
    ZodFunction = class _ZodFunction extends ZodType {
      constructor() {
        super(...arguments);
        this.validate = this.implement;
      }
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.function) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.function,
            received: ctx.parsedType
          });
          return INVALID;
        }
        function makeArgsIssue(args, error2) {
          return makeIssue({
            data: args,
            path: ctx.path,
            errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
            issueData: {
              code: ZodIssueCode.invalid_arguments,
              argumentsError: error2
            }
          });
        }
        function makeReturnsIssue(returns, error2) {
          return makeIssue({
            data: returns,
            path: ctx.path,
            errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
            issueData: {
              code: ZodIssueCode.invalid_return_type,
              returnTypeError: error2
            }
          });
        }
        const params = { errorMap: ctx.common.contextualErrorMap };
        const fn = ctx.data;
        if (this._def.returns instanceof ZodPromise) {
          const me = this;
          return OK(async function(...args) {
            const error2 = new ZodError([]);
            const parsedArgs = await me._def.args.parseAsync(args, params).catch((e) => {
              error2.addIssue(makeArgsIssue(args, e));
              throw error2;
            });
            const result = await Reflect.apply(fn, this, parsedArgs);
            const parsedReturns = await me._def.returns._def.type.parseAsync(result, params).catch((e) => {
              error2.addIssue(makeReturnsIssue(result, e));
              throw error2;
            });
            return parsedReturns;
          });
        } else {
          const me = this;
          return OK(function(...args) {
            const parsedArgs = me._def.args.safeParse(args, params);
            if (!parsedArgs.success) {
              throw new ZodError([makeArgsIssue(args, parsedArgs.error)]);
            }
            const result = Reflect.apply(fn, this, parsedArgs.data);
            const parsedReturns = me._def.returns.safeParse(result, params);
            if (!parsedReturns.success) {
              throw new ZodError([makeReturnsIssue(result, parsedReturns.error)]);
            }
            return parsedReturns.data;
          });
        }
      }
      parameters() {
        return this._def.args;
      }
      returnType() {
        return this._def.returns;
      }
      args(...items) {
        return new _ZodFunction({
          ...this._def,
          args: ZodTuple.create(items).rest(ZodUnknown.create())
        });
      }
      returns(returnType) {
        return new _ZodFunction({
          ...this._def,
          returns: returnType
        });
      }
      implement(func) {
        const validatedFunc = this.parse(func);
        return validatedFunc;
      }
      strictImplement(func) {
        const validatedFunc = this.parse(func);
        return validatedFunc;
      }
      static create(args, returns, params) {
        return new _ZodFunction({
          args: args ? args : ZodTuple.create([]).rest(ZodUnknown.create()),
          returns: returns || ZodUnknown.create(),
          typeName: ZodFirstPartyTypeKind.ZodFunction,
          ...processCreateParams(params)
        });
      }
    };
    ZodLazy = class extends ZodType {
      get schema() {
        return this._def.getter();
      }
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        const lazySchema = this._def.getter();
        return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
      }
    };
    ZodLazy.create = (getter, params) => {
      return new ZodLazy({
        getter,
        typeName: ZodFirstPartyTypeKind.ZodLazy,
        ...processCreateParams(params)
      });
    };
    ZodLiteral = class extends ZodType {
      _parse(input) {
        if (input.data !== this._def.value) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            received: ctx.data,
            code: ZodIssueCode.invalid_literal,
            expected: this._def.value
          });
          return INVALID;
        }
        return { status: "valid", value: input.data };
      }
      get value() {
        return this._def.value;
      }
    };
    ZodLiteral.create = (value, params) => {
      return new ZodLiteral({
        value,
        typeName: ZodFirstPartyTypeKind.ZodLiteral,
        ...processCreateParams(params)
      });
    };
    ZodEnum = class _ZodEnum extends ZodType {
      _parse(input) {
        if (typeof input.data !== "string") {
          const ctx = this._getOrReturnCtx(input);
          const expectedValues = this._def.values;
          addIssueToContext(ctx, {
            expected: util.joinValues(expectedValues),
            received: ctx.parsedType,
            code: ZodIssueCode.invalid_type
          });
          return INVALID;
        }
        if (!this._cache) {
          this._cache = new Set(this._def.values);
        }
        if (!this._cache.has(input.data)) {
          const ctx = this._getOrReturnCtx(input);
          const expectedValues = this._def.values;
          addIssueToContext(ctx, {
            received: ctx.data,
            code: ZodIssueCode.invalid_enum_value,
            options: expectedValues
          });
          return INVALID;
        }
        return OK(input.data);
      }
      get options() {
        return this._def.values;
      }
      get enum() {
        const enumValues = {};
        for (const val of this._def.values) {
          enumValues[val] = val;
        }
        return enumValues;
      }
      get Values() {
        const enumValues = {};
        for (const val of this._def.values) {
          enumValues[val] = val;
        }
        return enumValues;
      }
      get Enum() {
        const enumValues = {};
        for (const val of this._def.values) {
          enumValues[val] = val;
        }
        return enumValues;
      }
      extract(values2, newDef = this._def) {
        return _ZodEnum.create(values2, {
          ...this._def,
          ...newDef
        });
      }
      exclude(values2, newDef = this._def) {
        return _ZodEnum.create(this.options.filter((opt) => !values2.includes(opt)), {
          ...this._def,
          ...newDef
        });
      }
    };
    ZodEnum.create = createZodEnum;
    ZodNativeEnum = class extends ZodType {
      _parse(input) {
        const nativeEnumValues = util.getValidEnumValues(this._def.values);
        const ctx = this._getOrReturnCtx(input);
        if (ctx.parsedType !== ZodParsedType.string && ctx.parsedType !== ZodParsedType.number) {
          const expectedValues = util.objectValues(nativeEnumValues);
          addIssueToContext(ctx, {
            expected: util.joinValues(expectedValues),
            received: ctx.parsedType,
            code: ZodIssueCode.invalid_type
          });
          return INVALID;
        }
        if (!this._cache) {
          this._cache = new Set(util.getValidEnumValues(this._def.values));
        }
        if (!this._cache.has(input.data)) {
          const expectedValues = util.objectValues(nativeEnumValues);
          addIssueToContext(ctx, {
            received: ctx.data,
            code: ZodIssueCode.invalid_enum_value,
            options: expectedValues
          });
          return INVALID;
        }
        return OK(input.data);
      }
      get enum() {
        return this._def.values;
      }
    };
    ZodNativeEnum.create = (values2, params) => {
      return new ZodNativeEnum({
        values: values2,
        typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
        ...processCreateParams(params)
      });
    };
    ZodPromise = class extends ZodType {
      unwrap() {
        return this._def.type;
      }
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        if (ctx.parsedType !== ZodParsedType.promise && ctx.common.async === false) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.promise,
            received: ctx.parsedType
          });
          return INVALID;
        }
        const promisified = ctx.parsedType === ZodParsedType.promise ? ctx.data : Promise.resolve(ctx.data);
        return OK(promisified.then((data) => {
          return this._def.type.parseAsync(data, {
            path: ctx.path,
            errorMap: ctx.common.contextualErrorMap
          });
        }));
      }
    };
    ZodPromise.create = (schema, params) => {
      return new ZodPromise({
        type: schema,
        typeName: ZodFirstPartyTypeKind.ZodPromise,
        ...processCreateParams(params)
      });
    };
    ZodEffects = class extends ZodType {
      innerType() {
        return this._def.schema;
      }
      sourceType() {
        return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
      }
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        const effect = this._def.effect || null;
        const checkCtx = {
          addIssue: (arg) => {
            addIssueToContext(ctx, arg);
            if (arg.fatal) {
              status.abort();
            } else {
              status.dirty();
            }
          },
          get path() {
            return ctx.path;
          }
        };
        checkCtx.addIssue = checkCtx.addIssue.bind(checkCtx);
        if (effect.type === "preprocess") {
          const processed = effect.transform(ctx.data, checkCtx);
          if (ctx.common.async) {
            return Promise.resolve(processed).then(async (processed2) => {
              if (status.value === "aborted")
                return INVALID;
              const result = await this._def.schema._parseAsync({
                data: processed2,
                path: ctx.path,
                parent: ctx
              });
              if (result.status === "aborted")
                return INVALID;
              if (result.status === "dirty")
                return DIRTY(result.value);
              if (status.value === "dirty")
                return DIRTY(result.value);
              return result;
            });
          } else {
            if (status.value === "aborted")
              return INVALID;
            const result = this._def.schema._parseSync({
              data: processed,
              path: ctx.path,
              parent: ctx
            });
            if (result.status === "aborted")
              return INVALID;
            if (result.status === "dirty")
              return DIRTY(result.value);
            if (status.value === "dirty")
              return DIRTY(result.value);
            return result;
          }
        }
        if (effect.type === "refinement") {
          const executeRefinement = (acc) => {
            const result = effect.refinement(acc, checkCtx);
            if (ctx.common.async) {
              return Promise.resolve(result);
            }
            if (result instanceof Promise) {
              throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
            }
            return acc;
          };
          if (ctx.common.async === false) {
            const inner = this._def.schema._parseSync({
              data: ctx.data,
              path: ctx.path,
              parent: ctx
            });
            if (inner.status === "aborted")
              return INVALID;
            if (inner.status === "dirty")
              status.dirty();
            executeRefinement(inner.value);
            return { status: status.value, value: inner.value };
          } else {
            return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
              if (inner.status === "aborted")
                return INVALID;
              if (inner.status === "dirty")
                status.dirty();
              return executeRefinement(inner.value).then(() => {
                return { status: status.value, value: inner.value };
              });
            });
          }
        }
        if (effect.type === "transform") {
          if (ctx.common.async === false) {
            const base = this._def.schema._parseSync({
              data: ctx.data,
              path: ctx.path,
              parent: ctx
            });
            if (!isValid(base))
              return INVALID;
            const result = effect.transform(base.value, checkCtx);
            if (result instanceof Promise) {
              throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
            }
            return { status: status.value, value: result };
          } else {
            return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base) => {
              if (!isValid(base))
                return INVALID;
              return Promise.resolve(effect.transform(base.value, checkCtx)).then((result) => ({
                status: status.value,
                value: result
              }));
            });
          }
        }
        util.assertNever(effect);
      }
    };
    ZodEffects.create = (schema, effect, params) => {
      return new ZodEffects({
        schema,
        typeName: ZodFirstPartyTypeKind.ZodEffects,
        effect,
        ...processCreateParams(params)
      });
    };
    ZodEffects.createWithPreprocess = (preprocess2, schema, params) => {
      return new ZodEffects({
        schema,
        effect: { type: "preprocess", transform: preprocess2 },
        typeName: ZodFirstPartyTypeKind.ZodEffects,
        ...processCreateParams(params)
      });
    };
    ZodOptional = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 === ZodParsedType.undefined) {
          return OK(void 0);
        }
        return this._def.innerType._parse(input);
      }
      unwrap() {
        return this._def.innerType;
      }
    };
    ZodOptional.create = (type, params) => {
      return new ZodOptional({
        innerType: type,
        typeName: ZodFirstPartyTypeKind.ZodOptional,
        ...processCreateParams(params)
      });
    };
    ZodNullable = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 === ZodParsedType.null) {
          return OK(null);
        }
        return this._def.innerType._parse(input);
      }
      unwrap() {
        return this._def.innerType;
      }
    };
    ZodNullable.create = (type, params) => {
      return new ZodNullable({
        innerType: type,
        typeName: ZodFirstPartyTypeKind.ZodNullable,
        ...processCreateParams(params)
      });
    };
    ZodDefault = class extends ZodType {
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        let data = ctx.data;
        if (ctx.parsedType === ZodParsedType.undefined) {
          data = this._def.defaultValue();
        }
        return this._def.innerType._parse({
          data,
          path: ctx.path,
          parent: ctx
        });
      }
      removeDefault() {
        return this._def.innerType;
      }
    };
    ZodDefault.create = (type, params) => {
      return new ZodDefault({
        innerType: type,
        typeName: ZodFirstPartyTypeKind.ZodDefault,
        defaultValue: typeof params.default === "function" ? params.default : () => params.default,
        ...processCreateParams(params)
      });
    };
    ZodCatch = class extends ZodType {
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        const newCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          }
        };
        const result = this._def.innerType._parse({
          data: newCtx.data,
          path: newCtx.path,
          parent: {
            ...newCtx
          }
        });
        if (isAsync(result)) {
          return result.then((result2) => {
            return {
              status: "valid",
              value: result2.status === "valid" ? result2.value : this._def.catchValue({
                get error() {
                  return new ZodError(newCtx.common.issues);
                },
                input: newCtx.data
              })
            };
          });
        } else {
          return {
            status: "valid",
            value: result.status === "valid" ? result.value : this._def.catchValue({
              get error() {
                return new ZodError(newCtx.common.issues);
              },
              input: newCtx.data
            })
          };
        }
      }
      removeCatch() {
        return this._def.innerType;
      }
    };
    ZodCatch.create = (type, params) => {
      return new ZodCatch({
        innerType: type,
        typeName: ZodFirstPartyTypeKind.ZodCatch,
        catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
        ...processCreateParams(params)
      });
    };
    ZodNaN = class extends ZodType {
      _parse(input) {
        const parsedType2 = this._getType(input);
        if (parsedType2 !== ZodParsedType.nan) {
          const ctx = this._getOrReturnCtx(input);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: ZodParsedType.nan,
            received: ctx.parsedType
          });
          return INVALID;
        }
        return { status: "valid", value: input.data };
      }
    };
    ZodNaN.create = (params) => {
      return new ZodNaN({
        typeName: ZodFirstPartyTypeKind.ZodNaN,
        ...processCreateParams(params)
      });
    };
    BRAND = /* @__PURE__ */ Symbol("zod_brand");
    ZodBranded = class extends ZodType {
      _parse(input) {
        const { ctx } = this._processInputParams(input);
        const data = ctx.data;
        return this._def.type._parse({
          data,
          path: ctx.path,
          parent: ctx
        });
      }
      unwrap() {
        return this._def.type;
      }
    };
    ZodPipeline = class _ZodPipeline extends ZodType {
      _parse(input) {
        const { status, ctx } = this._processInputParams(input);
        if (ctx.common.async) {
          const handleAsync = async () => {
            const inResult = await this._def.in._parseAsync({
              data: ctx.data,
              path: ctx.path,
              parent: ctx
            });
            if (inResult.status === "aborted")
              return INVALID;
            if (inResult.status === "dirty") {
              status.dirty();
              return DIRTY(inResult.value);
            } else {
              return this._def.out._parseAsync({
                data: inResult.value,
                path: ctx.path,
                parent: ctx
              });
            }
          };
          return handleAsync();
        } else {
          const inResult = this._def.in._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          });
          if (inResult.status === "aborted")
            return INVALID;
          if (inResult.status === "dirty") {
            status.dirty();
            return {
              status: "dirty",
              value: inResult.value
            };
          } else {
            return this._def.out._parseSync({
              data: inResult.value,
              path: ctx.path,
              parent: ctx
            });
          }
        }
      }
      static create(a, b) {
        return new _ZodPipeline({
          in: a,
          out: b,
          typeName: ZodFirstPartyTypeKind.ZodPipeline
        });
      }
    };
    ZodReadonly = class extends ZodType {
      _parse(input) {
        const result = this._def.innerType._parse(input);
        const freeze = (data) => {
          if (isValid(data)) {
            data.value = Object.freeze(data.value);
          }
          return data;
        };
        return isAsync(result) ? result.then((data) => freeze(data)) : freeze(result);
      }
      unwrap() {
        return this._def.innerType;
      }
    };
    ZodReadonly.create = (type, params) => {
      return new ZodReadonly({
        innerType: type,
        typeName: ZodFirstPartyTypeKind.ZodReadonly,
        ...processCreateParams(params)
      });
    };
    late = {
      object: ZodObject.lazycreate
    };
    (function(ZodFirstPartyTypeKind2) {
      ZodFirstPartyTypeKind2["ZodString"] = "ZodString";
      ZodFirstPartyTypeKind2["ZodNumber"] = "ZodNumber";
      ZodFirstPartyTypeKind2["ZodNaN"] = "ZodNaN";
      ZodFirstPartyTypeKind2["ZodBigInt"] = "ZodBigInt";
      ZodFirstPartyTypeKind2["ZodBoolean"] = "ZodBoolean";
      ZodFirstPartyTypeKind2["ZodDate"] = "ZodDate";
      ZodFirstPartyTypeKind2["ZodSymbol"] = "ZodSymbol";
      ZodFirstPartyTypeKind2["ZodUndefined"] = "ZodUndefined";
      ZodFirstPartyTypeKind2["ZodNull"] = "ZodNull";
      ZodFirstPartyTypeKind2["ZodAny"] = "ZodAny";
      ZodFirstPartyTypeKind2["ZodUnknown"] = "ZodUnknown";
      ZodFirstPartyTypeKind2["ZodNever"] = "ZodNever";
      ZodFirstPartyTypeKind2["ZodVoid"] = "ZodVoid";
      ZodFirstPartyTypeKind2["ZodArray"] = "ZodArray";
      ZodFirstPartyTypeKind2["ZodObject"] = "ZodObject";
      ZodFirstPartyTypeKind2["ZodUnion"] = "ZodUnion";
      ZodFirstPartyTypeKind2["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
      ZodFirstPartyTypeKind2["ZodIntersection"] = "ZodIntersection";
      ZodFirstPartyTypeKind2["ZodTuple"] = "ZodTuple";
      ZodFirstPartyTypeKind2["ZodRecord"] = "ZodRecord";
      ZodFirstPartyTypeKind2["ZodMap"] = "ZodMap";
      ZodFirstPartyTypeKind2["ZodSet"] = "ZodSet";
      ZodFirstPartyTypeKind2["ZodFunction"] = "ZodFunction";
      ZodFirstPartyTypeKind2["ZodLazy"] = "ZodLazy";
      ZodFirstPartyTypeKind2["ZodLiteral"] = "ZodLiteral";
      ZodFirstPartyTypeKind2["ZodEnum"] = "ZodEnum";
      ZodFirstPartyTypeKind2["ZodEffects"] = "ZodEffects";
      ZodFirstPartyTypeKind2["ZodNativeEnum"] = "ZodNativeEnum";
      ZodFirstPartyTypeKind2["ZodOptional"] = "ZodOptional";
      ZodFirstPartyTypeKind2["ZodNullable"] = "ZodNullable";
      ZodFirstPartyTypeKind2["ZodDefault"] = "ZodDefault";
      ZodFirstPartyTypeKind2["ZodCatch"] = "ZodCatch";
      ZodFirstPartyTypeKind2["ZodPromise"] = "ZodPromise";
      ZodFirstPartyTypeKind2["ZodBranded"] = "ZodBranded";
      ZodFirstPartyTypeKind2["ZodPipeline"] = "ZodPipeline";
      ZodFirstPartyTypeKind2["ZodReadonly"] = "ZodReadonly";
    })(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
    instanceOfType = (cls, params = {
      message: `Input not instance of ${cls.name}`
    }) => custom((data) => data instanceof cls, params);
    stringType = ZodString.create;
    numberType = ZodNumber.create;
    nanType = ZodNaN.create;
    bigIntType = ZodBigInt.create;
    booleanType = ZodBoolean.create;
    dateType = ZodDate.create;
    symbolType = ZodSymbol.create;
    undefinedType = ZodUndefined.create;
    nullType = ZodNull.create;
    anyType = ZodAny.create;
    unknownType = ZodUnknown.create;
    neverType = ZodNever.create;
    voidType = ZodVoid.create;
    arrayType = ZodArray.create;
    objectType = ZodObject.create;
    strictObjectType = ZodObject.strictCreate;
    unionType = ZodUnion.create;
    discriminatedUnionType = ZodDiscriminatedUnion.create;
    intersectionType = ZodIntersection.create;
    tupleType = ZodTuple.create;
    recordType = ZodRecord.create;
    mapType = ZodMap.create;
    setType = ZodSet.create;
    functionType = ZodFunction.create;
    lazyType = ZodLazy.create;
    literalType = ZodLiteral.create;
    enumType = ZodEnum.create;
    nativeEnumType = ZodNativeEnum.create;
    promiseType = ZodPromise.create;
    effectsType = ZodEffects.create;
    optionalType = ZodOptional.create;
    nullableType = ZodNullable.create;
    preprocessType = ZodEffects.createWithPreprocess;
    pipelineType = ZodPipeline.create;
    ostring = () => stringType().optional();
    onumber = () => numberType().optional();
    oboolean = () => booleanType().optional();
    coerce = {
      string: ((arg) => ZodString.create({ ...arg, coerce: true })),
      number: ((arg) => ZodNumber.create({ ...arg, coerce: true })),
      boolean: ((arg) => ZodBoolean.create({
        ...arg,
        coerce: true
      })),
      bigint: ((arg) => ZodBigInt.create({ ...arg, coerce: true })),
      date: ((arg) => ZodDate.create({ ...arg, coerce: true }))
    };
    NEVER = INVALID;
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/external.js
var external_exports = {};
__export(external_exports, {
  BRAND: () => BRAND,
  DIRTY: () => DIRTY,
  EMPTY_PATH: () => EMPTY_PATH,
  INVALID: () => INVALID,
  NEVER: () => NEVER,
  OK: () => OK,
  ParseStatus: () => ParseStatus,
  Schema: () => ZodType,
  ZodAny: () => ZodAny,
  ZodArray: () => ZodArray,
  ZodBigInt: () => ZodBigInt,
  ZodBoolean: () => ZodBoolean,
  ZodBranded: () => ZodBranded,
  ZodCatch: () => ZodCatch,
  ZodDate: () => ZodDate,
  ZodDefault: () => ZodDefault,
  ZodDiscriminatedUnion: () => ZodDiscriminatedUnion,
  ZodEffects: () => ZodEffects,
  ZodEnum: () => ZodEnum,
  ZodError: () => ZodError,
  ZodFirstPartyTypeKind: () => ZodFirstPartyTypeKind,
  ZodFunction: () => ZodFunction,
  ZodIntersection: () => ZodIntersection,
  ZodIssueCode: () => ZodIssueCode,
  ZodLazy: () => ZodLazy,
  ZodLiteral: () => ZodLiteral,
  ZodMap: () => ZodMap,
  ZodNaN: () => ZodNaN,
  ZodNativeEnum: () => ZodNativeEnum,
  ZodNever: () => ZodNever,
  ZodNull: () => ZodNull,
  ZodNullable: () => ZodNullable,
  ZodNumber: () => ZodNumber,
  ZodObject: () => ZodObject,
  ZodOptional: () => ZodOptional,
  ZodParsedType: () => ZodParsedType,
  ZodPipeline: () => ZodPipeline,
  ZodPromise: () => ZodPromise,
  ZodReadonly: () => ZodReadonly,
  ZodRecord: () => ZodRecord,
  ZodSchema: () => ZodType,
  ZodSet: () => ZodSet,
  ZodString: () => ZodString,
  ZodSymbol: () => ZodSymbol,
  ZodTransformer: () => ZodEffects,
  ZodTuple: () => ZodTuple,
  ZodType: () => ZodType,
  ZodUndefined: () => ZodUndefined,
  ZodUnion: () => ZodUnion,
  ZodUnknown: () => ZodUnknown,
  ZodVoid: () => ZodVoid,
  addIssueToContext: () => addIssueToContext,
  any: () => anyType,
  array: () => arrayType,
  bigint: () => bigIntType,
  boolean: () => booleanType,
  coerce: () => coerce,
  custom: () => custom,
  date: () => dateType,
  datetimeRegex: () => datetimeRegex,
  defaultErrorMap: () => en_default,
  discriminatedUnion: () => discriminatedUnionType,
  effect: () => effectsType,
  enum: () => enumType,
  function: () => functionType,
  getErrorMap: () => getErrorMap,
  getParsedType: () => getParsedType,
  instanceof: () => instanceOfType,
  intersection: () => intersectionType,
  isAborted: () => isAborted,
  isAsync: () => isAsync,
  isDirty: () => isDirty,
  isValid: () => isValid,
  late: () => late,
  lazy: () => lazyType,
  literal: () => literalType,
  makeIssue: () => makeIssue,
  map: () => mapType,
  nan: () => nanType,
  nativeEnum: () => nativeEnumType,
  never: () => neverType,
  null: () => nullType,
  nullable: () => nullableType,
  number: () => numberType,
  object: () => objectType,
  objectUtil: () => objectUtil,
  oboolean: () => oboolean,
  onumber: () => onumber,
  optional: () => optionalType,
  ostring: () => ostring,
  pipeline: () => pipelineType,
  preprocess: () => preprocessType,
  promise: () => promiseType,
  quotelessJson: () => quotelessJson,
  record: () => recordType,
  set: () => setType,
  setErrorMap: () => setErrorMap,
  strictObject: () => strictObjectType,
  string: () => stringType,
  symbol: () => symbolType,
  transformer: () => effectsType,
  tuple: () => tupleType,
  undefined: () => undefinedType,
  union: () => unionType,
  unknown: () => unknownType,
  util: () => util,
  void: () => voidType
});
var init_external = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v3/external.js"() {
    init_errors();
    init_parseUtil();
    init_typeAliases();
    init_util();
    init_types();
    init_ZodError();
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/index.js
var init_zod = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/index.js"() {
    init_external();
    init_external();
  }
});

// src/acp/diagnostics.ts
function isPermissionDenialReason(value) {
  return permissionDenialReason.safeParse(value).success;
}
function isPermissionDiagnostic(value) {
  return permissionDiagnostic.safeParse(value).success;
}
function isUnrecognizedEditShape(value) {
  return unrecognizedEditShape.safeParse(value).success;
}
function isCompatibleDenialCheck(reason, check2) {
  if (reason === "request_unrecognized") return unrecognizedDenialCheck.safeParse(check2).success;
  if (reason === "request_ineligible") return ineligibleDenialCheck.safeParse(check2).success;
  return false;
}
function isActionCompatibleDenialCheck(check2, action, allowAnonymizedAction = false) {
  if (action == null || allowAnonymizedAction && action === "Denied action") return true;
  if (typeof action !== "string") return false;
  if (READ_OR_EDIT_ONLY_CHECKS.has(check2)) return action === "read" || action === "edit";
  if (EXECUTE_ONLY_CHECKS.has(check2)) return action === "execute";
  if (NON_FILE_ACTION_CHECKS.has(check2)) return action !== "read" && action !== "edit";
  if (check2 === "ineligible_kind") return action !== "read" && action !== "edit" && action !== "execute";
  return true;
}
function permissionDenialDetailOf(reason, detail, action, scope) {
  if (scope && "provider" in scope && scope.provider !== "antigravity") return;
  if (!isPermissionDenialReason(reason) || !detail || typeof detail !== "object" || Array.isArray(detail)) return;
  const candidate = detail;
  if (!isCompatibleDenialCheck(reason, candidate.check)) return;
  const allowAnonymized = scope?.allowAnonymizedAction === true;
  if (!isActionCompatibleDenialCheck(candidate.check, action, allowAnonymized)) return;
  const editShape = reason === "request_unrecognized" && candidate.check === "unrecognized_file_fields" && (action === void 0 || action === "edit" || allowAnonymized && action === "Denied action") && isUnrecognizedEditShape(candidate.editShape) ? candidate.editShape : void 0;
  return editShape ? { check: candidate.check, editShape } : { check: candidate.check };
}
function codes(values2, valid) {
  if (!Array.isArray(values2)) return;
  const kept = [...new Set(values2.filter(valid))];
  return kept.length ? kept : void 0;
}
function permissionDiagnosticsOf(values2) {
  return codes(values2, isPermissionDiagnostic);
}
function runSignalsOf(values2) {
  return codes(values2, (value) => runSignal.safeParse(value).success);
}
function safeCheckLabel(command) {
  const trimmed = command.trim();
  if (!trimmed || /[\x00-\x08\x0b-\x1f\x7f]/.test(trimmed)) return void 0;
  return SAFE_CHECK_LABEL_RE.exec(trimmed)?.[0];
}
function classifyToolKind(text2) {
  const normalized = text2.replaceAll("_", " ").trim();
  if (/^(?:read|view|list|search|find|grep|glob|inspect|cat|ls)\b/i.test(normalized)) return "read";
  if (/^(?:edit|write|replace|patch|create|delete|move|update|apply|str replace)\b/i.test(normalized)) return "edit";
  if (/^(?:execute|exec|bash|command|run|shell|terminal)\b/i.test(normalized)) return "execute";
  return void 0;
}
var adapterIssue, investigation, fileContentEvidence, PERMISSION_DENIAL_REASONS, PERMISSION_STAGE_CODES, RUN_SIGNALS, permissionDenialReason, permissionDiagnostic, runSignal, UNRECOGNIZED_DENIAL_CHECKS, INELIGIBLE_DENIAL_CHECKS, PERMISSION_DENIAL_CHECKS, UNRECOGNIZED_EDIT_SHAPES, unrecognizedDenialCheck, ineligibleDenialCheck, permissionDenialCheck, unrecognizedEditShape, READ_OR_EDIT_ONLY_CHECKS, EXECUTE_ONLY_CHECKS, NON_FILE_ACTION_CHECKS, SAFE_CHECK_LABEL_RE;
var init_diagnostics = __esm({
  "src/acp/diagnostics.ts"() {
    "use strict";
    init_zod();
    adapterIssue = external_exports.enum(["protocol_version", "session_missing"]);
    investigation = external_exports.object({
      issue: external_exports.enum(["file_content", "file_shape", "file_location", ...adapterIssue.options]),
      input: external_exports.enum(["explicit", "replacement", "unsupported", "session"]),
      provider: external_exports.enum(["antigravity", "grok"]),
      audit: external_exports.literal("checked")
    }).strict();
    fileContentEvidence = external_exports.object({
      gate: external_exports.enum(["file_content", "file_shape", "file_location"]),
      target: external_exports.enum(["single", "invalid"]),
      location: external_exports.enum(["absent", "matching", "unsupported_line", "conflicting"]),
      preview: external_exports.enum(["same_target_diff", "other_diff", "other", "multiple", "absent"]),
      output: external_exports.boolean(),
      metadata: external_exports.boolean(),
      directory: external_exports.boolean(),
      replacement: external_exports.literal(true).optional()
    }).strict();
    PERMISSION_DENIAL_REASONS = [
      // ACP client, before the permission policy sees the request.
      "no_escalation",
      // Permission policy (decidePermission), in order of precedence.
      "request_cancelled",
      "options_invalid",
      "request_repeated",
      "request_unrecognized",
      "request_ineligible",
      "review_disabled",
      "review_failed",
      "review_expired",
      // Forwarded to review without an approval. Not evidence of a reviewer's choice.
      "review_not_approved"
    ];
    PERMISSION_STAGE_CODES = [
      // Runner checks before the reviewer.
      "session_unverified",
      "turn_stopping",
      // Live controller.
      "request_not_reviewable",
      "review_unavailable",
      "review_not_allowed",
      "permission_expired",
      "permission_cancelled",
      // Review delivery and rechecks.
      "review_unverified",
      "review_link_changed",
      "review_declined",
      "review_lost"
    ];
    RUN_SIGNALS = [
      "provider_refused",
      "provider_cancelled",
      "access_required",
      "tool_failed",
      "sync_failed",
      "progress_not_saved"
    ];
    permissionDenialReason = external_exports.enum(PERMISSION_DENIAL_REASONS);
    permissionDiagnostic = external_exports.enum([...PERMISSION_DENIAL_REASONS, ...PERMISSION_STAGE_CODES]);
    runSignal = external_exports.enum(RUN_SIGNALS);
    UNRECOGNIZED_DENIAL_CHECKS = [
      "unrecognized_request_metadata",
      "unrecognized_input_shape",
      "unrecognized_identifier",
      "unrecognized_title",
      "unrecognized_file_fields",
      "unrecognized_execute_fields",
      "unrecognized_cwd",
      "unrecognized_preview",
      "unrecognized_output",
      "unrecognized_metadata",
      "unrecognized_target_count",
      "unrecognized_target_type",
      "unrecognized_target_conflict",
      "unrecognized_location_count",
      "unrecognized_location_shape",
      "unrecognized_location_path",
      "unrecognized_location_line",
      "unrecognized_command_fields"
    ];
    INELIGIBLE_DENIAL_CHECKS = [
      "ineligible_cwd",
      "ineligible_path_count",
      "ineligible_identifier",
      "ineligible_title",
      "ineligible_path_safety",
      "ineligible_command_fields",
      "ineligible_command_restriction",
      "ineligible_kind"
    ];
    PERMISSION_DENIAL_CHECKS = [
      ...UNRECOGNIZED_DENIAL_CHECKS,
      ...INELIGIBLE_DENIAL_CHECKS
    ];
    UNRECOGNIZED_EDIT_SHAPES = [
      "s0",
      "s1",
      "s2",
      "s3",
      "s4",
      "s5"
    ];
    unrecognizedDenialCheck = external_exports.enum(UNRECOGNIZED_DENIAL_CHECKS);
    ineligibleDenialCheck = external_exports.enum(INELIGIBLE_DENIAL_CHECKS);
    permissionDenialCheck = external_exports.enum(PERMISSION_DENIAL_CHECKS);
    unrecognizedEditShape = external_exports.enum(UNRECOGNIZED_EDIT_SHAPES);
    READ_OR_EDIT_ONLY_CHECKS = /* @__PURE__ */ new Set([
      "unrecognized_request_metadata",
      "unrecognized_file_fields",
      "unrecognized_preview",
      "unrecognized_output",
      "unrecognized_metadata",
      "unrecognized_target_count",
      "unrecognized_location_count",
      "unrecognized_location_shape",
      "unrecognized_location_path",
      "unrecognized_location_line"
    ]);
    EXECUTE_ONLY_CHECKS = /* @__PURE__ */ new Set([
      "unrecognized_execute_fields",
      "ineligible_command_restriction"
    ]);
    NON_FILE_ACTION_CHECKS = /* @__PURE__ */ new Set([
      "unrecognized_command_fields",
      "unrecognized_target_conflict"
    ]);
    SAFE_CHECK_LABEL_RE = /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|build|lint|typecheck|check)|(?:pnpm|yarn|npm) exec (?:vitest|jest|tsc|eslint|tsx)|npx (?:vitest|jest|tsc|eslint|tsx)|node --test|cargo (?:test|check|build|clippy|fmt)|cmake|ctest|pytest|python3? -m pytest|go (?:test|vet)|vitest|jest|tsc|bash -n|shellcheck|ruff(?: check)?|eslint|make (?:test|check))(?=\s|$)/;
  }
});

// src/acp/events.ts
function checkName(rawInput) {
  const raw = rawInput;
  const command = raw?.CommandLine ?? raw?.command ?? raw?.command_line;
  if (typeof command !== "string") return;
  return safeCheckLabel(command);
}
function normalizeToolKind(provider, u) {
  if (u.kind && u.kind !== "other") return u.kind;
  if (provider === "grok") {
    const xai = u._meta?.["x.ai/tool"];
    if (xai && typeof xai === "object") {
      if (typeof xai.kind === "string" && xai.kind && xai.kind !== "other") return xai.kind;
      if (typeof xai.name === "string") {
        const fromName = classifyToolKind(xai.name);
        if (fromName) return fromName;
      }
      if (typeof xai.label === "string") {
        const fromLabel = classifyToolKind(xai.label);
        if (fromLabel) return fromLabel;
      }
    }
    if (typeof u.title === "string") {
      const fromTitle = classifyToolKind(u.title);
      if (fromTitle) return fromTitle;
    }
  }
  return u.kind ?? void 0;
}
var TurnEvents;
var init_events = __esm({
  "src/acp/events.ts"() {
    "use strict";
    init_diagnostics();
    TurnEvents = class {
      constructor(provider, onEvent) {
        this.onEvent = onEvent;
        this.result = {
          provider,
          status: "error",
          exitCode: null,
          durationSeconds: 0,
          rawEventsCount: 0,
          response: "",
          stderr: "",
          toolCalls: [],
          deniedActions: [],
          warnings: []
        };
      }
      onEvent;
      tools = /* @__PURE__ */ new Map();
      denied = /* @__PURE__ */ new Set();
      signals = /* @__PURE__ */ new Set();
      lastSettledToolStatus;
      result;
      emit(event) {
        this.onEvent?.({ ...event, provider: this.result.provider, timestamp: (/* @__PURE__ */ new Date()).toISOString() });
      }
      deny(id, kind, displayName, reason, detail) {
        this.denied.add(id);
        const action = kind ?? "unknown";
        const safeReason = isPermissionDenialReason(reason) ? reason : void 0;
        const verified = permissionDenialDetailOf(safeReason, detail, action, { provider: this.result.provider });
        this.result.deniedActions.push({
          action,
          ...displayName && { displayName },
          ...safeReason && { reason: safeReason },
          ...verified
        });
        if (safeReason) this.emit({ type: "status", permissionDiagnostic: safeReason });
      }
      signal(code) {
        if (!this.signals.has(code)) this.emit({ type: "status", runSignal: code });
        this.signals.add(code);
      }
      update(u) {
        this.result.rawEventsCount++;
        if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text") {
          this.result.response += u.content.text;
          this.emit({ type: "text_delta", text: u.content.text });
        }
        if (u.sessionUpdate === "plan") this.emit({ type: "status", state: "planning" });
        if (u.sessionUpdate !== "tool_call" && u.sessionUpdate !== "tool_call_update") return;
        if (this.result.provider === "codex" && u._meta?.["factory/denied"] === true) {
          this.deny(u.toolCallId, u.kind, void 0, "no_escalation");
        } else if (this.result.provider === "claude" && u._meta?.["factory/denied"] === true) {
          this.deny(u.toolCallId, u.kind, void 0, "request_ineligible");
        } else if (this.result.provider === "codex" && u._meta?.["factory/providerDeclined"] === true) {
          this.deny(u.toolCallId, u.kind);
          this.signal("provider_refused");
        }
        let tool = this.tools.get(u.toolCallId);
        const resolvedKind = normalizeToolKind(this.result.provider, u);
        const effectiveKind = resolvedKind && resolvedKind !== "other" ? resolvedKind : tool?.name ?? resolvedKind ?? "tool";
        const command = effectiveKind === "execute" ? checkName(u.rawInput) : void 0;
        if (!tool) {
          tool = { name: effectiveKind, status: "active", stepIndex: this.tools.size };
          if (command) tool.parameters = { command };
          this.tools.set(u.toolCallId, tool);
          this.result.toolCalls.push(tool);
          this.emit({ type: "tool_start", toolName: tool.name, stepIndex: tool.stepIndex, parameters: tool.parameters });
        } else if ((tool.name === "other" || tool.name === "tool") && resolvedKind && resolvedKind !== "other") {
          tool.name = resolvedKind;
        }
        if (command) tool.parameters = { command };
        if (tool.status !== "active" || u.status !== "completed" && u.status !== "failed") return;
        tool.status = u.status === "completed" && !this.denied.has(u.toolCallId) ? "done" : "error";
        this.lastSettledToolStatus = tool.status;
        if (tool.status === "error") tool.error = { message: "ACP tool failed or was denied." };
        if (u.status === "failed" && !this.denied.has(u.toolCallId)) this.signal("tool_failed");
        this.emit({ type: "tool_end", toolName: tool.name, stepIndex: tool.stepIndex, error: tool.error, parameters: tool.parameters });
      }
      complete({ stopReason, usage, _meta }) {
        const r = this.result;
        r.numTurns = 1;
        if (usage) {
          r.usage = {
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            totalTokens: usage.totalTokens,
            thinkingTokens: usage.thoughtTokens ?? void 0,
            cacheReadTokens: usage.cachedReadTokens ?? void 0
          };
          this.emit({ type: "checkpoint", usage: r.usage });
        }
        const progress = r.toolCalls.some((t) => t.status === "done") || !!r.response.trim();
        if ((r.provider === "grok" || r.provider === "codex") && stopReason === "cancelled" && r.deniedActions.length) {
          r.status = "denied";
          r.error = "An action was denied. Review changes and request a scoped follow-up if needed.";
        } else if (stopReason === "cancelled") {
          this.signal("provider_cancelled");
          r.status = "cancelled";
          r.error = "The ACP server cancelled the turn.";
        } else if (r.deniedActions.length || stopReason === "refusal") {
          if (stopReason === "refusal") this.signal("provider_refused");
          r.status = progress ? "partial" : "denied";
          r.error = "An action was denied. Review changes and request a scoped follow-up if needed.";
        } else if (stopReason !== "end_turn" || r.toolCalls.some((t) => t.status === "active") || this.lastSettledToolStatus === "error") {
          r.status = progress ? "partial" : "error";
          r.error = "The ACP turn or a tool did not complete. Review partial work.";
        } else {
          r.status = "success";
          const boundary = _meta?.["factory/codexFinal"];
          if (r.provider === "codex" && boundary?.length === r.response.length && typeof boundary.offset === "number" && Number.isSafeInteger(boundary.offset) && boundary.offset > 0 && boundary.offset < r.response.length) {
            r.response = r.response.slice(boundary.offset);
          }
        }
      }
      finish(start) {
        const r = this.result;
        r.durationSeconds = (Date.now() - start) / 1e3;
        if (r.status === "auth_required") this.signal("access_required");
        if (this.signals.size) r.signals = [...this.signals];
        this.emit({
          type: "result",
          status: r.status,
          conversationId: r.conversationId,
          response: r.response,
          ...r.model && { model: r.model },
          ...r.effort && { effort: r.effort },
          error: r.error,
          durationSeconds: r.durationSeconds,
          numTurns: r.numTurns,
          usage: r.usage,
          deniedActions: r.deniedActions.map(({ action, reason }) => ({ action, ...reason && { reason } }))
        });
        return r;
      }
    };
  }
});

// src/adapters/grok-path.ts
import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve, sep } from "node:path";
function executable(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}
function trusted(file, home, cwd) {
  const uid = process.getuid?.();
  if (uid === void 0 || !executable(file)) return false;
  try {
    for (const candidate of [file, realpathSync(file)]) {
      if (!candidate.startsWith(home + sep)) return false;
      for (let entry = candidate; entry !== dirname(entry); entry = dirname(entry)) {
        const stat2 = statSync(entry);
        if (stat2.uid !== uid || stat2.mode & 18) return false;
        if (stat2.isDirectory() && (existsSync(join(entry, ".git")) || entry === cwd && cwd !== home)) return false;
        if (entry === home) break;
      }
    }
    return true;
  } catch {
    return false;
  }
}
function sameFile(a, b) {
  try {
    const left = statSync(a, { bigint: true });
    const right = statSync(b, { bigint: true });
    return left.dev === right.dev && left.ino === right.ino;
  } catch {
    return false;
  }
}
function grokPath(path = process.env.PATH ?? "", cwd = process.cwd(), home = homedir()) {
  if (!isAbsolute(home) || home !== resolve(home) || home === "/") return path;
  const entries = path.split(delimiter);
  const dispatcher = join(home, ".local/state/omarchy/agent-accounts/bin");
  const user = join(home, ".local/bin");
  if (!entries.includes(dispatcher)) return path;
  const first = entries.findIndex((dir) => executable(resolve(cwd, dir, "grok")));
  if (entries[first] !== dispatcher) return path;
  const system = entries.findIndex((dir, index) => index > first && (dir === "/usr/bin" || dir === "/bin"));
  if (system < 0 || entries.slice(0, system).includes(user)) return path;
  const binary = join(user, "grok");
  if (!trusted(join(dispatcher, "grok"), home, cwd) || !trusted(binary, home, cwd)) return path;
  for (const dir of entries.slice(first + 1, system)) {
    const candidate = resolve(cwd, dir, "grok");
    if (!executable(candidate)) continue;
    if (!isAbsolute(dir) || dir !== resolve(dir) || !trusted(candidate, home, cwd) || !sameFile(candidate, binary)) return path;
  }
  return [...entries.slice(0, system), user, ...entries.slice(system).filter((dir) => dir !== user)].join(delimiter);
}
var init_grok_path = __esm({
  "src/adapters/grok-path.ts"() {
    "use strict";
  }
});

// src/adapters/versions.ts
import { execFile } from "node:child_process";
import { accessSync as accessSync2, constants as constants2, statSync as statSync2 } from "node:fs";
import { delimiter as delimiter2, isAbsolute as isAbsolute2, join as join2 } from "node:path";
import { promisify } from "node:util";
async function modelLauncher(adapter, availability, signal) {
  signal?.throwIfAborted();
  const info = availability ?? await adapter.checkAvailability({ signal });
  signal?.throwIfAborted();
  const route = verifiedRoutes.get(info);
  if (!route || route.adapter !== adapter || !info.available || info.status !== "available" || info.resolvedPath !== route.binary || info.binary !== adapter.binary || info.provider !== adapter.id) {
    throw new Error("Unable to list models: CLI verification failed.");
  }
  verifiedRoutes.delete(info);
  return route;
}
function launcher(binary, path) {
  if (isAbsolute2(binary)) return binary;
  for (const dir of path.split(delimiter2)) {
    if (!isAbsolute2(dir)) continue;
    const file = join2(dir, binary);
    try {
      accessSync2(file, constants2.X_OK);
      if (statSync2(file).isFile()) return file;
    } catch {
    }
  }
}
function isCliVersion(value) {
  return typeof value === "string" && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value);
}
function detectedVersion(provider, output) {
  let version2;
  switch (provider) {
    case "antigravity":
      version2 = output;
      break;
    case "codex":
      version2 = /^codex-cli (\S+)$/.exec(output)?.[1];
      break;
    case "grok": {
      version2 = /^grok (\S+) \([a-f0-9]+, public \d+\.\d+\.\d+\) \[unified\]$/.exec(output)?.[1];
      break;
    }
    case "claude": {
      version2 = /^(\S+) \(Claude Code\)$/.exec(output)?.[1];
      break;
    }
  }
  return isCliVersion(version2) ? version2 : void 0;
}
function supportsLaunch(provider, help, stderr) {
  switch (provider) {
    case "antigravity": {
      if (help) return /^\s*Usage:\s+agy acp(?:\s|$)/m.test(help);
      const usage = stderr.split(/\r?\n/).filter((line) => /^\s*usage\s*:/i.test(line));
      return usage.length === 1 && /^\s*Usage:\s+agy acp(?:\s|$)/.test(usage[0]);
    }
    case "grok":
      return /^\s*Usage:\s+grok agent stdio(?:\s|$)/m.test(help);
    case "codex":
      return /^Usage:\s+codex app-server(?:\s|$)/m.test(help) && /^\s*--stdio(?:\s|$)/m.test(help);
    case "claude":
      return /^Usage:\s+claude(?:\s|$)/m.test(help) && [
        "restricted",
        "safe-mode",
        "no-chrome",
        "disable-slash-commands",
        "permission-mode",
        "resume",
        "session-id",
        "model",
        "effort",
        "strict-mcp-config",
        "tools",
        "setting-sources",
        "include-partial-messages"
      ].every((flag) => new RegExp(`^\\s*(?:-\\w,\\s*)?--${flag}(?:\\s|$)`, "m").test(help));
  }
}
async function checkCliAvailability(adapter, options = {}) {
  const { id, binary, displayName, agentLabel, protocol, launch } = adapter;
  const path = options.path ?? (binary === "grok" ? grokPath(process.env.PATH, options.cwd) : process.env.PATH ?? "");
  const resolvedPath = launcher(binary, path);
  const base = { provider: id, binary, displayName, agentLabel, protocol, launch, resolvedPath };
  const missing2 = { ...base, available: false, status: "missing_binary", reason: `${displayName} not found on PATH.` };
  if (!resolvedPath) return missing2;
  const { HOME, USER, SHELL, LANG } = process.env;
  const env = { PATH: path, HOME, USER, SHELL, LANG };
  if (id === "antigravity") env.AGY_CLI_DISABLE_AUTO_UPDATE = "true";
  if (id === "claude") env.DISABLE_AUTOUPDATER = "1";
  const deadline = Date.now() + PROBE_TIMEOUT_MS;
  const probe = (args) => exec(resolvedPath, args, {
    cwd: "/",
    env,
    signal: options.signal,
    timeout: Math.max(1, deadline - Date.now()),
    killSignal: "SIGKILL",
    maxBuffer: 128 * 1024
  });
  let version2;
  try {
    const versionArgs = id === "grok" ? ["--no-auto-update", "--version"] : ["--version"];
    const info = await probe(versionArgs);
    version2 = detectedVersion(id, info.stdout.trim());
    if (version2) {
      const helpArgs = id === "codex" ? ["app-server", "--help"] : id === "claude" ? ["--help"] : [...launch.args, "--help"];
      const help = await probe(helpArgs);
      if (supportsLaunch(id, help.stdout, help.stderr)) {
        const available = {
          ...base,
          available: true,
          status: "available",
          version: version2,
          ...id === "codex" ? { acpBridge: "local-app-server" } : {},
          ...id === "claude" ? { acpBridge: "local-agent-sdk" } : {}
        };
        verifiedRoutes.set(available, { adapter, binary: resolvedPath, path });
        return available;
      }
    }
  } catch (error2) {
    if (error2.code === "ENOENT") return missing2;
  }
  return { ...base, version: version2, available: false, status: "error", reason: `Could not verify ${displayName} CLI identity and protocol support.` };
}
var SUPPORTED_VERSIONS, exec, PROBE_TIMEOUT_MS, verifiedRoutes;
var init_versions = __esm({
  "src/adapters/versions.ts"() {
    "use strict";
    init_grok_path();
    SUPPORTED_VERSIONS = Object.freeze({
      antigravity: "1.5.29",
      grok: "2.0.15",
      codex: "0.177.3",
      claude: "2.1.355"
    });
    exec = promisify(execFile);
    PROBE_TIMEOUT_MS = 1e4;
    verifiedRoutes = /* @__PURE__ */ new WeakMap();
  }
});

// src/adapters/antigravity.ts
import { execFile as execFile3 } from "node:child_process";
import { promisify as promisify2 } from "node:util";
function parseAgyModelsOutput(output) {
  const models = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const raw = rawLine.replace(ANSI_ESCAPE, "").trim();
    if (/^(fetching|loading)\b/i.test(raw)) continue;
    const match = /^(\S+)\t(.+)$/.exec(raw);
    if (match) {
      const id = match[1];
      models.push({ id, displayName: match[2].trim() || id, provider: "antigravity", raw });
    }
  }
  return models;
}
var discover, ANSI_ESCAPE, AntigravityAdapter;
var init_antigravity = __esm({
  "src/adapters/antigravity.ts"() {
    "use strict";
    init_versions();
    discover = promisify2(execFile3);
    ANSI_ESCAPE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;
    AntigravityAdapter = class {
      id = "antigravity";
      displayName = "Antigravity";
      agentLabel = "[Antigravity]";
      protocol = "acp";
      launch = { command: "agy", args: ["acp"] };
      binary;
      defaultTimeoutSeconds;
      killGraceMs;
      constructor(options = {}) {
        this.binary = options.binaryPath ?? this.launch.command;
        this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
        this.killGraceMs = options.killGraceMs ?? 1500;
      }
      checkAvailability(options) {
        return checkCliAvailability(this, options);
      }
      async listModels(availability, signal) {
        const { binary, path } = await modelLauncher(this, availability, signal);
        try {
          const { stdout } = await discover(binary, ["models"], {
            cwd: "/",
            env: { ...process.env, PATH: path, AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
            signal,
            timeout: 3e4,
            killSignal: "SIGKILL"
          });
          return parseAgyModelsOutput(stdout);
        } catch (err) {
          const { stderr, stdout } = err;
          if (/authentication|not authenticated|log in|sign in/i.test(`${stderr} ${stdout}`)) {
            throw new Error("Antigravity CLI requires an authorized local account.");
          }
          throw new Error("Unable to list models with `agy models`.");
        }
      }
    };
  }
});

// src/adapters/worker-env.ts
function vettedEnv(provider, cwd, extraEnv) {
  const env = { PWD: cwd };
  for (const key of provider === "claude" ? [...inherited, "CLAUDE_CONFIG_DIR"] : inherited) {
    env[key] = extraEnv && Object.hasOwn(extraEnv, key) ? extraEnv[key] : process.env[key];
  }
  return env;
}
var inherited;
var init_worker_env = __esm({
  "src/adapters/worker-env.ts"() {
    "use strict";
    inherited = [
      "HOME",
      "PATH",
      "USER",
      "SHELL",
      "LANG",
      "XDG_RUNTIME_DIR",
      "DBUS_SESSION_BUS_ADDRESS",
      "XDG_CONFIG_HOME",
      "XDG_CACHE_HOME",
      "TMPDIR",
      "CARGO_HOME",
      "RUSTUP_HOME",
      "GOPATH",
      "VIRTUAL_ENV",
      "PNPM_HOME",
      "PKG_CONFIG_PATH"
    ];
  }
});

// src/adapters/claude.ts
var ClaudeAdapter;
var init_claude = __esm({
  "src/adapters/claude.ts"() {
    "use strict";
    init_versions();
    init_worker_env();
    ClaudeAdapter = class {
      id = "claude";
      displayName = "Claude Code";
      agentLabel = "[Claude]";
      protocol = "acp";
      launch = { command: "claude", args: [] };
      binary;
      defaultTimeoutSeconds;
      killGraceMs;
      constructor(options = {}) {
        this.binary = options.binaryPath ?? this.launch.command;
        this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
        this.killGraceMs = options.killGraceMs ?? 1500;
      }
      checkAvailability(options) {
        return checkCliAvailability(this, options);
      }
      async listModels(availability, signal) {
        const { binary, path } = await modelLauncher(this, availability, signal);
        const { listClaudeModels } = await import("./claude-bridge.mjs");
        return listClaudeModels(binary, vettedEnv(this.id, "/", { PATH: path }), signal);
      }
    };
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/jsonrpc.js
function treatSessionNotFoundAsSuccess(method, response, success) {
  if (method !== "session/close" && method !== "session/delete") {
    return response;
  }
  return response.catch((error2) => {
    if (error2 instanceof RequestError && error2.code === -32002) {
      return success();
    }
    throw error2;
  });
}
function isRequestMessage(value) {
  return isJsonRpcEnvelope(value) && "id" in value && typeof value["method"] === "string" && isJsonRpcId(value["id"]);
}
function isResponseMessage(value) {
  if (!isJsonRpcEnvelope(value) || "method" in value) {
    return false;
  }
  if (!("id" in value) || !isJsonRpcId(value["id"])) {
    return false;
  }
  const hasResult = Object.hasOwn(value, "result");
  const hasError = Object.hasOwn(value, "error");
  if (hasResult === hasError) {
    return false;
  }
  return !hasError || isErrorResponse(value["error"]);
}
function isNotificationMessage(value) {
  return isJsonRpcEnvelope(value) && !("id" in value) && typeof value["method"] === "string";
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function isJsonRpcEnvelope(value) {
  return isRecord(value) && value["jsonrpc"] === "2.0";
}
function isJsonRpcId(value) {
  return value === null || typeof value === "string" || typeof value === "number" && Number.isFinite(value);
}
function isResponseShapedMessage(value) {
  return isRecord(value) && !("method" in value) && ("id" in value || "result" in value || "error" in value);
}
function cancelRequestId(params) {
  if (!isRecord(params) || !isJsonRpcId(params["requestId"])) {
    return void 0;
  }
  return params["requestId"];
}
function isErrorResponse(value) {
  return isRecord(value) && typeof value["code"] === "number" && Number.isInteger(value["code"]) && typeof value["message"] === "string";
}
function openTaskChannel() {
  const { port1: receiver, port2: sender } = new MessageChannel();
  const channel = { sender, receiver };
  receiver.onmessage = () => {
    tasksAwaited.shift()?.();
    if (tasksAwaited.length > 0) {
      return;
    }
    if (channel.receiver.unref) {
      channel.receiver.unref();
    } else {
      channel.receiver.close();
      taskChannel = void 0;
    }
  };
  return channel;
}
function nextTask() {
  return new Promise((resolve12) => {
    if (typeof MessageChannel !== "function") {
      if (typeof setImmediate === "function") {
        setImmediate(resolve12);
      } else {
        setTimeout(resolve12, 0);
      }
      return;
    }
    taskChannel ??= openTaskChannel();
    if (tasksAwaited.push(resolve12) === 1) {
      taskChannel.receiver.ref?.();
    }
    taskChannel.sender.postMessage(void 0);
  });
}
function rejectedPromise(error2) {
  const promise = Promise.reject(error2);
  promise.catch(() => {
  });
  return promise;
}
function errorDetails(error2) {
  if (error2 instanceof Error) {
    return error2.message;
  }
  if (typeof error2 === "object" && error2 != null && "message" in error2 && typeof error2.message === "string") {
    return error2.message;
  }
  return void 0;
}
function isZodError(error2) {
  return typeof error2 === "object" && error2 !== null && "name" in error2 && error2.name === "ZodError" && "issues" in error2 && Array.isArray(error2.issues) && "format" in error2 && typeof error2.format === "function";
}
function describeInvalidMessage(message) {
  if (Array.isArray(message)) {
    return { type: "array" };
  }
  if (isRecord(message)) {
    return { type: "object", keys: Object.keys(message) };
  }
  return { type: message === null ? "null" : typeof message };
}
function errorToResult(error2) {
  if (error2 instanceof RequestError) {
    return error2.toResult();
  }
  if (isZodError(error2)) {
    return RequestError.invalidParams(error2.format()).toResult();
  }
  const details = errorDetails(error2);
  try {
    return RequestError.internalError(details ? JSON.parse(details) : {}).toResult();
  } catch {
    return RequestError.internalError({ details }).toResult();
  }
}
function requestCancelledError(reason) {
  if (reason instanceof RequestError && reason.code === -32800) {
    return reason;
  }
  return RequestError.requestCancelled(reason);
}
function errorToRequestResult(error2, signal) {
  const requestCancelled = abortErrorToRequestCancelled(error2, signal);
  return requestCancelled ? requestCancelled.toResult() : errorToResult(error2);
}
function abortErrorToRequestCancelled(error2, signal) {
  if (!signal.aborted || !isAbortError(error2)) {
    return void 0;
  }
  return requestCancelledError(signal.reason);
}
function isAbortError(error2) {
  if (typeof error2 !== "object" || error2 === null) {
    return false;
  }
  const maybeAbortError = error2;
  return maybeAbortError.name === "AbortError" || maybeAbortError.code === "ABORT_ERR";
}
function protocolErrorResponse(error2) {
  return {
    jsonrpc: "2.0",
    id: null,
    error: error2.toErrorResponse()
  };
}
var CANCEL_REQUEST_METHOD, Handled, taskChannel, tasksAwaited, RequestResponder, nullIdResponders, HandlerRegistration, ConnectionContext, Connection, ConnectionBuilder, RequestError;
var init_jsonrpc = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/jsonrpc.js"() {
    CANCEL_REQUEST_METHOD = "$/cancel_request";
    Handled = {
      /**
       * Marks a message as handled.
       */
      yes() {
        return { handled: true };
      },
      /**
       * Leaves a message unhandled so later handlers can process it.
       */
      no(message, retry = false) {
        return { handled: false, message, retry };
      }
    };
    tasksAwaited = [];
    RequestResponder = class {
      id;
      sendResult;
      signal;
      finishRequest;
      didRespond = false;
      constructor(id, sendResult, signal = new AbortController().signal, finishRequest) {
        this.id = id;
        this.sendResult = sendResult;
        this.signal = signal;
        this.finishRequest = finishRequest;
      }
      /**
       * Whether this request has already received a response.
       */
      get responded() {
        return this.didRespond;
      }
      /**
       * Sends a successful JSON-RPC response.
       */
      respond(response) {
        return this.respondWithResult({ result: response ?? null });
      }
      /**
       * Sends an error JSON-RPC response.
       */
      respondWithError(error2) {
        const errorResponse = error2 instanceof RequestError ? error2.toErrorResponse() : error2;
        return this.respondWithResult({ error: errorResponse });
      }
      /**
       * Sends a complete JSON-RPC result payload.
       */
      respondWithResult(result) {
        if (this.didRespond) {
          return rejectedPromise(new Error("JSON-RPC request already responded"));
        }
        this.didRespond = true;
        return this.sendResult(result).finally(() => {
          this.finishRequest?.();
        });
      }
    };
    nullIdResponders = /* @__PURE__ */ new WeakSet();
    HandlerRegistration = class {
      disposeHandler;
      active = true;
      constructor(disposeHandler) {
        this.disposeHandler = disposeHandler;
      }
      /**
       * Unregisters the associated handler.
       */
      dispose() {
        if (!this.active) {
          return;
        }
        this.active = false;
        this.disposeHandler();
      }
      /**
       * Supports explicit resource management with `using`.
       */
      [Symbol.dispose]() {
        this.dispose();
      }
      /**
       * Returns this registration for call sites that intentionally keep it active.
       */
      runIndefinitely() {
        return this;
      }
    };
    ConnectionContext = class {
      connection;
      constructor(connection) {
        this.connection = connection;
      }
      /**
       * Sends a request over the connection.
       */
      sendRequest(method, params, mapResponse, options) {
        return this.connection.sendRequest(method, params, mapResponse, options);
      }
      /**
       * Sends a notification over the connection.
       */
      sendNotification(method, params) {
        return this.connection.sendNotification(method, params);
      }
      /**
       * Sends a protocol-level request cancellation notification.
       */
      sendCancelRequest(requestId) {
        return this.connection.sendCancelRequest(requestId);
      }
      /**
       * Registers a handler that can be disposed independently.
       */
      addDynamicHandler(handler) {
        return this.connection.addDynamicHandler(handler);
      }
      /**
       * AbortSignal that aborts when the connection closes.
       *
       * Unless `close()` closed the connection, notifications received before it
       * closed can still reach their handlers after the signal aborts.
       */
      get signal() {
        return this.connection.signal;
      }
      /**
       * Promise that resolves when the connection closes.
       *
       * Unless `close()` closed the connection, notifications received before it
       * closed can still reach their handlers after this resolves.
       */
      get closed() {
        return this.connection.closed;
      }
    };
    Connection = class {
      pendingResponses = /* @__PURE__ */ new Map();
      incomingRequests = /* @__PURE__ */ new Map();
      nextRequestId = 0;
      staticHandlers = [];
      dynamicHandlers = /* @__PURE__ */ new Set();
      fallbackHandlers = [];
      stream;
      writeQueue = Promise.resolve();
      abortController = new AbortController();
      closedPromise;
      retryQueue = [];
      context = new ConnectionContext(this);
      receiveReader;
      // Whether `close()` closed the connection. Otherwise the peer ended its
      // stream, or reading or writing failed, and the notifications received
      // before then are still dispatched: the peer sent them before it went away.
      closedLocally = false;
      constructor(requestHandlerOrStream, notificationHandlerOrHandlers, streamOrOptions, options) {
        if (typeof requestHandlerOrStream === "function") {
          const requestHandler = requestHandlerOrStream;
          const notificationHandler = notificationHandlerOrHandlers;
          const stream2 = streamOrOptions;
          this.initialize(stream2, [
            ...options?.handlers ?? [],
            this.legacyHandler(requestHandler, notificationHandler)
          ], options);
          return;
        }
        const stream = requestHandlerOrStream;
        const handlers = notificationHandlerOrHandlers;
        const connectionOptions = streamOrOptions;
        this.initialize(stream, [...connectionOptions?.handlers ?? [], ...handlers], connectionOptions);
      }
      /**
       * Creates a builder for configuring a handler-based connection.
       */
      static builder() {
        return new ConnectionBuilder();
      }
      /**
       * Runs an operation while the connection is open, then closes the connection.
       *
       * If the stream closes before `op` settles, the returned promise rejects with
       * the connection close reason.
       */
      runUntil(op) {
        let opSettled = false;
        const opPromise = Promise.resolve().then(() => op(this.context)).finally(() => {
          opSettled = true;
        });
        const closedPromise = this.closed.then(() => {
          if (opSettled) {
            return new Promise(() => {
            });
          }
          throw this.closedReason();
        });
        return Promise.race([opPromise, closedPromise]).finally(() => {
          opSettled = true;
          this.close();
        });
      }
      /**
       * Adds a handler after the connection has started.
       *
       * Any messages queued with `Handled.no(message, true)` are retried after the
       * handler is added.
       */
      addDynamicHandler(handler) {
        this.dynamicHandlers.add(handler);
        if (this.retryQueue.length > 0) {
          for (const message of this.retryQueue.splice(0)) {
            void this.processIncomingMessage(message).catch((error2) => this.shutdown(error2));
          }
        }
        return new HandlerRegistration(() => {
          this.dynamicHandlers.delete(handler);
        });
      }
      /**
       * AbortSignal that aborts when the connection closes.
       *
       * Unless `close()` closed the connection, notifications received before it
       * closed can still reach their handlers after the signal aborts.
       */
      get signal() {
        return this.abortController.signal;
      }
      /**
       * Promise that resolves when the connection closes.
       *
       * Unless `close()` closed the connection, notifications received before it
       * closed can still reach their handlers after this resolves.
       */
      get closed() {
        return this.closedPromise;
      }
      /** @internal */
      getContext() {
        return this.context;
      }
      /**
       * Sends a JSON-RPC request.
       *
       * `mapResponse` can convert the raw result before the returned promise
       * resolves.
       */
      sendRequest(method, params, mapResponse, options = {}) {
        if (this.abortController.signal.aborted) {
          return rejectedPromise(this.closedReason());
        }
        const request = this.prepareRequest(method, params, mapResponse, options);
        const requestSent = this.sendMessage(request.message);
        void requestSent.catch(() => {
        });
        if (options.cancellationSignal?.aborted) {
          request.cancel();
        }
        return request.response;
      }
      /**
       * Sends a protocol-level request cancellation notification.
       */
      sendCancelRequest(requestId) {
        return this.sendNotification(CANCEL_REQUEST_METHOD, { requestId });
      }
      /**
       * Sends a JSON-RPC notification.
       */
      sendNotification(method, params) {
        if (this.abortController.signal.aborted) {
          return rejectedPromise(this.closedReason());
        }
        return this.sendMessage({ jsonrpc: "2.0", method, params });
      }
      prepareRequest(method, params, mapResponse, options = {}) {
        const id = this.nextRequestId++;
        let cancel = () => {
        };
        const response = new Promise((resolve12, reject) => {
          const pendingResponse = {
            resolve: (value) => {
              try {
                resolve12(mapResponse ? mapResponse(value) : value);
              } catch (error2) {
                reject(error2);
              }
            },
            reject
          };
          cancel = () => {
            if (pendingResponse.cancellationSent) {
              return;
            }
            pendingResponse.cancellationSent = true;
            pendingResponse.cleanup?.();
            void this.sendCancelRequest(id).catch(() => {
            });
            if (options.stopWaitingOnCancel) {
              pendingResponse.abandoned = true;
              reject(requestCancelledError(options.cancellationSignal?.reason));
            }
          };
          options.cancellationSignal?.addEventListener("abort", cancel, {
            once: true
          });
          pendingResponse.cleanup = () => {
            options.cancellationSignal?.removeEventListener("abort", cancel);
          };
          this.pendingResponses.set(id, pendingResponse);
        });
        response.catch(() => {
        });
        return {
          message: { jsonrpc: "2.0", id, method, params },
          response,
          cancel: () => cancel()
        };
      }
      /**
       * Closes the connection and rejects pending requests. Messages received but
       * not yet dispatched are dropped. Does nothing once the connection is closed.
       */
      close(error2) {
        if (this.abortController.signal.aborted) {
          return;
        }
        this.closedLocally = true;
        this.shutdown(error2);
      }
      /**
       * Closes the connection because its peer closed, as when the peer ends its
       * stream: notifications already received are still dispatched.
       *
       * @internal
       */
      closeFromPeer(error2) {
        this.shutdown(error2);
      }
      shutdown(error2) {
        if (this.abortController.signal.aborted) {
          return;
        }
        const closeError = error2 ?? new Error("ACP connection closed");
        this.abortController.abort(closeError);
        for (const pendingResponse of this.pendingResponses.values()) {
          pendingResponse.cleanup?.();
          pendingResponse.reject(closeError);
        }
        this.pendingResponses.clear();
        for (const controller of this.incomingRequests.values()) {
          controller.abort(closeError);
        }
        this.incomingRequests.clear();
        void this.receiveReader?.cancel(closeError).catch(() => {
        });
      }
      initialize(stream, handlers, options) {
        this.stream = stream;
        this.staticHandlers = handlers;
        this.fallbackHandlers = [...options?.fallbackHandlers ?? []];
        this.closedPromise = new Promise((resolve12) => {
          this.abortController.signal.addEventListener("abort", () => resolve12());
        });
        void nextTask();
        void this.receive();
      }
      legacyHandler(requestHandler, notificationHandler) {
        return {
          handleMessage: async (message, cx) => {
            if (message.kind === "request") {
              const result = await requestHandler(message.method, message.params, cx);
              await message.responder.respond(result);
            } else {
              await notificationHandler(message.method, message.params, cx);
            }
            return Handled.yes();
          }
        };
      }
      async receive() {
        let closeError = void 0;
        try {
          const reader = this.stream.readable.getReader();
          this.receiveReader = reader;
          try {
            while (!this.abortController.signal.aborted) {
              const { value: message, done } = await reader.read();
              if (this.abortController.signal.aborted) {
                break;
              }
              if (done) {
                break;
              }
              this.receiveUnvalidatedMessage(message);
              await nextTask();
            }
          } finally {
            if (this.receiveReader === reader) {
              this.receiveReader = void 0;
            }
            reader.releaseLock();
          }
        } catch (error2) {
          closeError = error2;
        } finally {
          this.shutdown(closeError);
        }
      }
      receiveUnvalidatedMessage(message) {
        if (Array.isArray(message)) {
          void this.sendMessage(protocolErrorResponse(RequestError.invalidRequest(void 0, "JSON-RPC batches are not supported"))).catch(() => {
          });
          return;
        }
        if (!isRequestMessage(message) && !isNotificationMessage(message) && !isResponseShapedMessage(message)) {
          void this.sendMessage(protocolErrorResponse(RequestError.invalidRequest(message))).catch(() => {
          });
          return;
        }
        this.receiveMessage(message);
      }
      receiveMessage(message) {
        if (this.abortController.signal.aborted) {
          return Promise.resolve();
        }
        if (!isRecord(message)) {
          console.error("Invalid message", describeInvalidMessage(message));
          return Promise.resolve();
        }
        if ("method" in message) {
          if (!("id" in message)) {
            this.handleProtocolNotification(message);
          }
          return this.processIncomingMessage(this.toIncomingMessage(message)).catch((error2) => this.shutdown(error2));
        } else if ("id" in message) {
          this.handleResponse(message);
        } else {
          console.error("Invalid message", describeInvalidMessage(message));
        }
        return Promise.resolve();
      }
      // Once the connection is closed, a request can no longer be answered, so
      // only notifications are still dispatched, unless `close()` closed it.
      dispatchStopped(message) {
        return this.abortController.signal.aborted && (this.closedLocally || message.kind === "request");
      }
      async processIncomingMessage(message) {
        if (this.dispatchStopped(message)) {
          return;
        }
        let current2 = message;
        let retry = false;
        try {
          for (const handler of [
            ...this.staticHandlers,
            ...this.dynamicHandlers.values(),
            ...this.fallbackHandlers
          ]) {
            if (this.dispatchStopped(current2)) {
              return;
            }
            const result = await handler.handleMessage(current2, this.context) ?? {
              handled: true
            };
            if (result.handled) {
              return;
            }
            current2 = result.message ?? current2;
            retry = retry || Boolean(result.retry);
          }
          if (retry) {
            this.retryQueue.push(current2);
          } else if (current2.kind === "request") {
            await current2.responder.respondWithError(RequestError.methodNotFound(current2.method));
          }
        } catch (error2) {
          if (this.dispatchStopped(current2)) {
            return;
          }
          if (current2.kind === "request" && !current2.responder.responded) {
            await current2.responder.respondWithResult(errorToRequestResult(error2, current2.responder.signal));
          } else {
            const response = errorToResult(error2);
            if ("error" in response) {
              console.error("Error handling notification", {
                method: message.method,
                code: response.error.code,
                message: response.error.message
              });
            }
          }
        }
      }
      toIncomingMessage(message) {
        if ("id" in message) {
          const abortController = new AbortController();
          this.incomingRequests.set(message.id, abortController);
          const finishRequest = () => {
            if (this.incomingRequests.get(message.id) === abortController) {
              this.incomingRequests.delete(message.id);
            }
          };
          const responder = new RequestResponder(message.id, (result) => {
            const response = {
              jsonrpc: "2.0",
              id: nullIdResponders.has(responder) ? null : message.id,
              ...result
            };
            return this.sendMessage(response);
          }, abortController.signal, finishRequest);
          return {
            kind: "request",
            method: message.method,
            params: message.params,
            raw: message,
            signal: abortController.signal,
            responder
          };
        }
        return {
          kind: "notification",
          method: message.method,
          params: message.params,
          raw: message
        };
      }
      handleResponse(response) {
        const pendingResponse = this.pendingResponses.get(response.id);
        if (pendingResponse) {
          this.pendingResponses.delete(response.id);
          pendingResponse.cleanup?.();
          if (pendingResponse.abandoned) {
            return;
          }
          if (!isResponseMessage(response)) {
            pendingResponse.reject(RequestError.invalidRequest(response));
          } else if ("result" in response) {
            pendingResponse.resolve(response.result);
          } else {
            const { code, message, data } = response.error;
            pendingResponse.reject(new RequestError(code, message, data));
          }
        } else {
          console.error("Got response to unknown request", response.id);
        }
      }
      handleProtocolNotification(message) {
        if (message.method !== CANCEL_REQUEST_METHOD) {
          return;
        }
        const requestId = cancelRequestId(message.params);
        if (requestId === void 0) {
          return;
        }
        const controller = this.incomingRequests.get(requestId);
        if (!controller || controller.signal.aborted) {
          return;
        }
        controller.abort(RequestError.requestCancelled({ requestId }));
      }
      closedReason() {
        return this.abortController.signal.reason ?? new Error("ACP connection closed");
      }
      async sendMessage(message) {
        if (this.abortController.signal.aborted) {
          return rejectedPromise(this.closedReason());
        }
        this.writeQueue = this.writeQueue.then(async () => {
          if (this.abortController.signal.aborted) {
            throw this.closedReason();
          }
          const writer = this.stream.writable.getWriter();
          try {
            await writer.write(message);
          } finally {
            writer.releaseLock();
          }
        }).catch((error2) => {
          this.shutdown(error2);
          throw error2;
        });
        return this.writeQueue;
      }
    };
    ConnectionBuilder = class {
      handlers = [];
      fallbackHandlers = [];
      connectionName;
      /**
       * Sets a diagnostic name used by handlers created from this builder.
       */
      name(name) {
        this.connectionName = name;
        return this;
      }
      /**
       * Adds a raw JSON-RPC handler to the handler chain.
       */
      withHandler(handler) {
        this.handlers.push(handler);
        return this;
      }
      /**
       * Adds a fallback after static and dynamic handlers. Each connection snapshots
       * this registration alongside the builder's other handlers.
       */
      withFallbackHandler(handler) {
        this.fallbackHandlers.push(handler);
        return this;
      }
      /**
       * Adds a handler that can inspect every incoming request or notification.
       *
       * Observer callbacks that return void pass the message through to later
       * handlers. Return `Handled.yes()` to stop dispatch explicitly.
       */
      onReceiveMessage(handler) {
        return this.withHandler({
          handleMessage: async (message, cx) => await handler(message, cx) ?? Handled.no(message),
          describe: () => this.connectionName ?? "onReceiveMessage"
        });
      }
      /**
       * Adds a typed request handler for one method.
       */
      onReceiveRequest(method, parse3, handler) {
        return this.withHandler({
          handleMessage: async (message, cx) => {
            if (message.kind !== "request" || message.method !== method) {
              return Handled.no(message);
            }
            const request = parse3(message.params);
            return await handler(request, message.responder, cx) ?? Handled.yes();
          },
          describe: () => `${this.connectionName ?? "request"}:${method}`
        });
      }
      /**
       * Adds a typed notification handler for one method.
       */
      onReceiveNotification(method, parse3, handler) {
        return this.withHandler({
          handleMessage: async (message, cx) => {
            if (message.kind !== "notification" || message.method !== method) {
              return Handled.no(message);
            }
            const notification = parse3(message.params);
            return await handler(notification, cx) ?? Handled.yes();
          },
          describe: () => `${this.connectionName ?? "notification"}:${method}`
        });
      }
      /**
       * Connects the configured handlers to a stream.
       */
      connect(stream, options) {
        return new Connection(stream, this.handlers, {
          ...options,
          fallbackHandlers: [
            ...options?.fallbackHandlers ?? [],
            ...this.fallbackHandlers
          ]
        });
      }
      /**
       * Connects to a stream for the lifetime of `op`, then closes the connection.
       */
      connectWith(stream, op, options) {
        return this.connect(stream, options).runUntil(op);
      }
    };
    RequestError = class _RequestError extends Error {
      code;
      /**
       * Additional JSON-RPC error data.
       */
      data;
      constructor(code, message, data) {
        super(message);
        this.code = code;
        this.name = "RequestError";
        this.data = data;
      }
      /**
       * Invalid JSON was received by the server. An error occurred on the server while parsing the JSON text.
       */
      static parseError(data, additionalMessage) {
        return new _RequestError(-32700, `Parse error${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
      }
      /**
       * The JSON sent is not a valid Request object.
       */
      static invalidRequest(data, additionalMessage) {
        return new _RequestError(-32600, `Invalid request${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
      }
      /**
       * The method does not exist / is not available.
       */
      static methodNotFound(method) {
        return new _RequestError(-32601, `"Method not found": ${method}`, {
          method
        });
      }
      /**
       * Invalid method parameter(s).
       */
      static invalidParams(data, additionalMessage) {
        return new _RequestError(-32602, `Invalid params${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
      }
      /**
       * Internal JSON-RPC error.
       */
      static internalError(data, additionalMessage) {
        return new _RequestError(-32603, `Internal error${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
      }
      /**
       * Execution of the request was aborted.
       */
      static requestCancelled(data, additionalMessage) {
        return new _RequestError(-32800, `Request cancelled${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
      }
      /**
       * Authentication required.
       */
      static authRequired(data, additionalMessage) {
        return new _RequestError(-32e3, `Authentication required${additionalMessage ? `: ${additionalMessage}` : ""}`, data);
      }
      /**
       * A referenced resource, such as a session or file, does not exist.
       *
       * For an unknown or inactive session, prefer
       * {@link RequestError.sessionNotFound}, which sets `data.sessionId` as the
       * protocol expects.
       */
      static resourceNotFound(uri) {
        return new _RequestError(-32002, `Resource not found${uri ? `: ${uri}` : ""}`, uri && { uri });
      }
      /**
       * The session named by a session-scoped request does not exist or is not
       * active on this connection.
       *
       * Produces a `-32002` (Resource not found) error with `data.sessionId` set
       * to the requested session ID.
       */
      static sessionNotFound(sessionId) {
        return new _RequestError(-32002, "Resource not found", {
          sessionId
        });
      }
      /**
       * No supported protocol version is at or below the requested version.
       *
       * Produces a `-32022` error whose data lists the `requested` version and the
       * `supported` versions.
       */
      static unsupportedProtocolVersion(requested, supported) {
        return new _RequestError(-32022, "Unsupported protocol version", {
          requested,
          supported: [...supported]
        });
      }
      /**
       * Converts this error to a JSON-RPC result object.
       */
      toResult() {
        return {
          error: {
            code: this.code,
            message: this.message,
            data: this.data
          }
        };
      }
      /**
       * Converts this error to a JSON-RPC error response payload.
       */
      toErrorResponse() {
        return {
          code: this.code,
          message: this.message,
          data: this.data
        };
      }
    };
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/stream-limits.js
function resolveMaxMessageBytes(value) {
  const maxMessageBytes = value ?? DEFAULT_MAX_MESSAGE_BYTES;
  if (!Number.isSafeInteger(maxMessageBytes) || maxMessageBytes <= 0) {
    throw new RangeError("maxMessageBytes must be a positive safe integer");
  }
  return maxMessageBytes;
}
var DEFAULT_MAX_MESSAGE_BYTES, MessageTooLargeError, MessageBuffer;
var init_stream_limits = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/stream-limits.js"() {
    DEFAULT_MAX_MESSAGE_BYTES = 32 * 1024 * 1024;
    MessageTooLargeError = class extends Error {
      maxMessageBytes;
      constructor(maxMessageBytes) {
        super(`Incoming ACP data exceeds the configured ${maxMessageBytes} byte limit`);
        this.maxMessageBytes = maxMessageBytes;
        this.name = "MessageTooLargeError";
      }
    };
    MessageBuffer = class {
      #buffer = new Uint8Array(0);
      #length = 0;
      #maxMessageBytes;
      constructor(maxMessageBytes) {
        this.#maxMessageBytes = resolveMaxMessageBytes(maxMessageBytes);
      }
      get byteLength() {
        return this.#length;
      }
      get lastByte() {
        return this.#buffer[this.#length - 1];
      }
      #checkAppend(byteLength) {
        if (byteLength > this.#maxMessageBytes - this.#length) {
          this.clear();
          throw new MessageTooLargeError(this.#maxMessageBytes);
        }
      }
      append(bytes) {
        this.#checkAppend(bytes.byteLength);
        const length = this.#length + bytes.byteLength;
        if (length > this.#buffer.byteLength) {
          const capacity = Math.min(this.#maxMessageBytes, Math.max(length, this.#buffer.byteLength * 2, 1024));
          const buffer = new Uint8Array(capacity);
          buffer.set(this.#buffer.subarray(0, this.#length));
          this.#buffer = buffer;
        }
        this.#buffer.set(bytes, this.#length);
        this.#length = length;
      }
      take() {
        const bytes = this.#buffer.subarray(0, this.#length);
        this.clear();
        return bytes;
      }
      clear() {
        this.#buffer = new Uint8Array(0);
        this.#length = 0;
      }
    };
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/line-buffer.js
function stripCarriageReturn(line) {
  return line[line.byteLength - 1] === carriageReturn ? line.subarray(0, -1) : line;
}
var newline, carriageReturn, LineBuffer;
var init_line_buffer = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/line-buffer.js"() {
    init_stream_limits();
    newline = 10;
    carriageReturn = 13;
    LineBuffer = class {
      /** Bytes of the current (incomplete) line, carried across chunks. */
      #pending;
      #maxMessageBytes;
      #splitOnCarriageReturn;
      /** Whether the last line ended at a CR whose LF may start the next chunk. */
      #afterCarriageReturn = false;
      constructor(maxMessageBytes, { splitOnCarriageReturn = false } = {}) {
        this.#maxMessageBytes = resolveMaxMessageBytes(maxMessageBytes);
        this.#pending = new MessageBuffer(Math.min(Number.MAX_SAFE_INTEGER, this.#maxMessageBytes + 1));
        this.#splitOnCarriageReturn = splitOnCarriageReturn;
      }
      /**
       * Consumes a chunk, yielding each complete line without its line ending.
       */
      *push(chunk) {
        let start = 0;
        if (this.#afterCarriageReturn && chunk.byteLength > 0) {
          this.#afterCarriageReturn = false;
          if (chunk[0] === newline) {
            start = 1;
          }
        }
        let newlineIndex = chunk.indexOf(newline, start);
        let carriageReturnIndex = this.#splitOnCarriageReturn ? chunk.indexOf(carriageReturn, start) : -1;
        while (newlineIndex !== -1 || carriageReturnIndex !== -1) {
          if (carriageReturnIndex === -1 || newlineIndex !== -1 && newlineIndex < carriageReturnIndex) {
            yield this.#takeLine(chunk.subarray(start, newlineIndex));
            start = newlineIndex + 1;
            newlineIndex = chunk.indexOf(newline, start);
          } else {
            yield this.#takeLine(chunk.subarray(start, carriageReturnIndex));
            start = carriageReturnIndex + 1;
            if (start === chunk.byteLength) {
              this.#afterCarriageReturn = true;
            } else if (chunk[start] === newline) {
              start++;
              newlineIndex = chunk.indexOf(newline, start);
            }
            carriageReturnIndex = chunk.indexOf(carriageReturn, start);
          }
        }
        if (start < chunk.byteLength) {
          const tail = chunk.subarray(start);
          this.#checkLine(tail);
          this.#pending.append(tail);
        }
      }
      /**
       * Returns the trailing unterminated line and resets the buffer, or
       * undefined if no bytes are buffered.
       */
      flush() {
        this.#afterCarriageReturn = false;
        if (this.#pending.byteLength === 0) {
          return void 0;
        }
        return stripCarriageReturn(this.#pending.take());
      }
      clear() {
        this.#afterCarriageReturn = false;
        this.#pending.clear();
      }
      #takeLine(tail) {
        this.#checkLine(tail);
        if (this.#pending.byteLength === 0) {
          return stripCarriageReturn(tail);
        }
        this.#pending.append(tail);
        return stripCarriageReturn(this.#pending.take());
      }
      #checkLine(tail) {
        const lastByte = tail.byteLength > 0 ? tail[tail.byteLength - 1] : this.#pending.lastByte;
        const byteLength = this.#pending.byteLength + tail.byteLength - (lastByte === carriageReturn ? 1 : 0);
        if (byteLength > this.#maxMessageBytes) {
          this.clear();
          throw new MessageTooLargeError(this.#maxMessageBytes);
        }
      }
    };
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/stream.js
function failureAfterQueued() {
  let waiting;
  return {
    fail(controller, error2) {
      if (waiting) {
        return;
      }
      if ((controller.desiredSize ?? 1) > 0) {
        controller.error(error2);
      } else {
        waiting = { error: error2 };
      }
    },
    pull(controller) {
      if (waiting) {
        controller.error(waiting.error);
      }
    }
  };
}
function ndJsonStream(output, input, options = {}) {
  const maxMessageBytes = resolveMaxMessageBytes(options.maxMessageBytes);
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();
  let cancelled = false;
  let inputReader;
  let outputWrite = Promise.resolve();
  const failure = failureAfterQueued();
  const writeJson = (message) => {
    const content = JSON.stringify(message) + "\n";
    const write = outputWrite.then(async () => {
      const writer = output.getWriter();
      try {
        await writer.write(textEncoder.encode(content));
      } finally {
        writer.releaseLock();
      }
    });
    outputWrite = write.catch(() => {
    });
    return write;
  };
  const readable = new ReadableStream({
    async start(controller) {
      const lines = new LineBuffer(maxMessageBytes);
      const enqueueLine = async (lineBytes) => {
        const trimmedLine = textDecoder.decode(lineBytes).trim();
        if (!trimmedLine) {
          return;
        }
        let message;
        try {
          message = JSON.parse(trimmedLine);
        } catch {
          await writeJson(protocolErrorResponse(RequestError.parseError()));
          return;
        }
        if (Array.isArray(message)) {
          await writeJson(protocolErrorResponse(RequestError.invalidRequest(void 0, "JSON-RPC batches are not supported")));
        } else if (isRecord(message)) {
          controller.enqueue(message);
        } else {
          await writeJson(protocolErrorResponse(RequestError.invalidRequest(message)));
        }
      };
      const reader = input.getReader();
      inputReader = reader;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (cancelled) {
            return;
          }
          if (done) {
            break;
          }
          if (!value) {
            continue;
          }
          for (const line of lines.push(value)) {
            await enqueueLine(line);
            if (cancelled) {
              return;
            }
          }
        }
        if (cancelled) {
          return;
        }
        const lastLine = lines.flush();
        if (lastLine) {
          await enqueueLine(lastLine);
        }
      } catch (err) {
        if (cancelled) {
          return;
        }
        failure.fail(controller, err);
        void reader.cancel(err).catch(() => {
        });
        return;
      } finally {
        lines.clear();
        if (inputReader === reader) {
          inputReader = void 0;
        }
        reader.releaseLock();
      }
      if (cancelled) {
        return;
      }
      controller.close();
    },
    pull(controller) {
      failure.pull(controller);
    },
    cancel(reason) {
      cancelled = true;
      return inputReader?.cancel(reason);
    }
  });
  const writable = new WritableStream({
    write(message) {
      return writeJson(message);
    }
  });
  return { readable, writable };
}
var init_stream = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/stream.js"() {
    init_jsonrpc();
    init_line_buffer();
    init_stream_limits();
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/schema/index.js
var AGENT_METHODS, CLIENT_METHODS;
var init_schema = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/schema/index.js"() {
    AGENT_METHODS = {
      initialize: "initialize",
      authenticate: "authenticate",
      providers_list: "providers/list",
      providers_set: "providers/set",
      providers_disable: "providers/disable",
      session_new: "session/new",
      session_load: "session/load",
      session_set_mode: "session/set_mode",
      session_set_config_option: "session/set_config_option",
      session_prompt: "session/prompt",
      session_cancel: "session/cancel",
      mcp_message: "mcp/message",
      session_list: "session/list",
      session_delete: "session/delete",
      session_fork: "session/fork",
      session_archive: "session/archive",
      session_unarchive: "session/unarchive",
      session_status: "session/status",
      session_options: "session/options",
      session_set_title: "session/set_title",
      session_resume: "session/resume",
      session_close: "session/close",
      logout: "logout",
      auth_status: "auth/status",
      quota_status: "quota/status"
    };
    CLIENT_METHODS = {
      session_request_permission: "session/request_permission",
      session_update: "session/update",
      fs_write_text_file: "fs/write_text_file",
      fs_read_text_file: "fs/read_text_file",
      terminal_create: "terminal/create",
      terminal_output: "terminal/output",
      terminal_release: "terminal/release",
      terminal_wait_for_exit: "terminal/wait_for_exit",
      terminal_kill: "terminal/kill",
      mcp_message: "mcp/message",
      elicitation_create: "elicitation/create",
      elicitation_complete: "elicitation/complete",
      auth_status_update: "auth/status_update",
      quota_status_update: "quota/status_update"
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/core.js
// @__NO_SIDE_EFFECTS__
function $constructor(name, initializer3, params) {
  function init(inst, def) {
    var _a;
    Object.defineProperty(inst, "_zod", {
      value: inst._zod ?? {},
      enumerable: false
    });
    (_a = inst._zod).traits ?? (_a.traits = /* @__PURE__ */ new Set());
    inst._zod.traits.add(name);
    initializer3(inst, def);
    for (const k in _.prototype) {
      if (!(k in inst))
        Object.defineProperty(inst, k, { value: _.prototype[k].bind(inst) });
    }
    inst._zod.constr = _;
    inst._zod.def = def;
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    var _a;
    const inst = params?.Parent ? new Definition() : this;
    init(inst, def);
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    for (const fn of inst._zod.deferred) {
      fn();
    }
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}
var NEVER2, $ZodAsyncError, globalConfig;
var init_core = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/core.js"() {
    NEVER2 = Object.freeze({
      status: "aborted"
    });
    $ZodAsyncError = class extends Error {
      constructor() {
        super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
      }
    };
    globalConfig = {};
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/util.js
var util_exports = {};
__export(util_exports, {
  BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES,
  Class: () => Class,
  NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES,
  aborted: () => aborted,
  allowsEval: () => allowsEval,
  assert: () => assert,
  assertEqual: () => assertEqual,
  assertIs: () => assertIs,
  assertNever: () => assertNever,
  assertNotEqual: () => assertNotEqual,
  assignProp: () => assignProp,
  cached: () => cached,
  captureStackTrace: () => captureStackTrace,
  cleanEnum: () => cleanEnum,
  cleanRegex: () => cleanRegex,
  clone: () => clone,
  createTransparentProxy: () => createTransparentProxy,
  defineLazy: () => defineLazy,
  esc: () => esc,
  escapeRegex: () => escapeRegex,
  extend: () => extend,
  finalizeIssue: () => finalizeIssue,
  floatSafeRemainder: () => floatSafeRemainder2,
  getElementAtPath: () => getElementAtPath,
  getEnumValues: () => getEnumValues,
  getLengthableOrigin: () => getLengthableOrigin,
  getParsedType: () => getParsedType2,
  getSizableOrigin: () => getSizableOrigin,
  isObject: () => isObject,
  isPlainObject: () => isPlainObject,
  issue: () => issue,
  joinValues: () => joinValues,
  jsonStringifyReplacer: () => jsonStringifyReplacer,
  merge: () => merge,
  normalizeParams: () => normalizeParams,
  nullish: () => nullish,
  numKeys: () => numKeys,
  omit: () => omit,
  optionalKeys: () => optionalKeys,
  partial: () => partial,
  pick: () => pick,
  prefixIssues: () => prefixIssues,
  primitiveTypes: () => primitiveTypes,
  promiseAllObject: () => promiseAllObject,
  propertyKeyTypes: () => propertyKeyTypes,
  randomString: () => randomString,
  required: () => required,
  stringifyPrimitive: () => stringifyPrimitive,
  unwrapMessage: () => unwrapMessage
});
function assertEqual(val) {
  return val;
}
function assertNotEqual(val) {
  return val;
}
function assertIs(_arg) {
}
function assertNever(_x) {
  throw new Error();
}
function assert(_) {
}
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values2 = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values2;
}
function joinValues(array2, separator = "|") {
  return array2.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
function cached(getter) {
  const set = false;
  return {
    get value() {
      if (!set) {
        const value = getter();
        Object.defineProperty(this, "value", { value });
        return value;
      }
      throw new Error("cached value already set");
    }
  };
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder2(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
function defineLazy(object2, key, getter) {
  const set = false;
  Object.defineProperty(object2, key, {
    get() {
      if (!set) {
        const value = getter();
        object2[key] = value;
        return value;
      }
      throw new Error("cached value already set");
    },
    set(v) {
      Object.defineProperty(object2, key, {
        value: v
        // configurable: true,
      });
    },
    configurable: true
  });
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function getElementAtPath(obj, path) {
  if (!path)
    return obj;
  return path.reduce((acc, key) => acc?.[key], obj);
}
function promiseAllObject(promisesObj) {
  const keys = Object.keys(promisesObj);
  const promises = keys.map((key) => promisesObj[key]);
  return Promise.all(promises).then((results) => {
    const resolvedObj = {};
    for (let i = 0; i < keys.length; i++) {
      resolvedObj[keys[i]] = results[i];
    }
    return resolvedObj;
  });
}
function randomString(length = 10) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let str = "";
  for (let i = 0; i < length; i++) {
    str += chars[Math.floor(Math.random() * chars.length)];
  }
  return str;
}
function esc(str) {
  return JSON.stringify(str);
}
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function numKeys(data) {
  let keyCount = 0;
  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      keyCount++;
    }
  }
  return keyCount;
}
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function createTransparentProxy(getter) {
  let target;
  return new Proxy({}, {
    get(_, prop, receiver) {
      target ?? (target = getter());
      return Reflect.get(target, prop, receiver);
    },
    set(_, prop, value, receiver) {
      target ?? (target = getter());
      return Reflect.set(target, prop, value, receiver);
    },
    has(_, prop) {
      target ?? (target = getter());
      return Reflect.has(target, prop);
    },
    deleteProperty(_, prop) {
      target ?? (target = getter());
      return Reflect.deleteProperty(target, prop);
    },
    ownKeys(_) {
      target ?? (target = getter());
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(_, prop) {
      target ?? (target = getter());
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    defineProperty(_, prop, descriptor) {
      target ?? (target = getter());
      return Reflect.defineProperty(target, prop, descriptor);
    }
  });
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin === "optional" && shape[k]._zod.optout === "optional";
  });
}
function pick(schema, mask) {
  const newShape = {};
  const currDef = schema._zod.def;
  for (const key in mask) {
    if (!(key in currDef.shape)) {
      throw new Error(`Unrecognized key: "${key}"`);
    }
    if (!mask[key])
      continue;
    newShape[key] = currDef.shape[key];
  }
  return clone(schema, {
    ...schema._zod.def,
    shape: newShape,
    checks: []
  });
}
function omit(schema, mask) {
  const newShape = { ...schema._zod.def.shape };
  const currDef = schema._zod.def;
  for (const key in mask) {
    if (!(key in currDef.shape)) {
      throw new Error(`Unrecognized key: "${key}"`);
    }
    if (!mask[key])
      continue;
    delete newShape[key];
  }
  return clone(schema, {
    ...schema._zod.def,
    shape: newShape,
    checks: []
  });
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const def = {
    ...schema._zod.def,
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    },
    checks: []
    // delete existing checks
  };
  return clone(schema, def);
}
function merge(a, b) {
  return clone(a, {
    ...a._zod.def,
    get shape() {
      const _shape = { ...a._zod.def.shape, ...b._zod.def.shape };
      assignProp(this, "shape", _shape);
      return _shape;
    },
    catchall: b._zod.def.catchall,
    checks: []
    // delete existing checks
  });
}
function partial(Class2, schema, mask) {
  const oldShape = schema._zod.def.shape;
  const shape = { ...oldShape };
  if (mask) {
    for (const key in mask) {
      if (!(key in oldShape)) {
        throw new Error(`Unrecognized key: "${key}"`);
      }
      if (!mask[key])
        continue;
      shape[key] = Class2 ? new Class2({
        type: "optional",
        innerType: oldShape[key]
      }) : oldShape[key];
    }
  } else {
    for (const key in oldShape) {
      shape[key] = Class2 ? new Class2({
        type: "optional",
        innerType: oldShape[key]
      }) : oldShape[key];
    }
  }
  return clone(schema, {
    ...schema._zod.def,
    shape,
    checks: []
  });
}
function required(Class2, schema, mask) {
  const oldShape = schema._zod.def.shape;
  const shape = { ...oldShape };
  if (mask) {
    for (const key in mask) {
      if (!(key in shape)) {
        throw new Error(`Unrecognized key: "${key}"`);
      }
      if (!mask[key])
        continue;
      shape[key] = new Class2({
        type: "nonoptional",
        innerType: oldShape[key]
      });
    }
  } else {
    for (const key in oldShape) {
      shape[key] = new Class2({
        type: "nonoptional",
        innerType: oldShape[key]
      });
    }
  }
  return clone(schema, {
    ...schema._zod.def,
    shape,
    // optional: [],
    checks: []
  });
}
function aborted(x, startIndex = 0) {
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true)
      return true;
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a;
    (_a = iss).path ?? (_a.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function finalizeIssue(iss, ctx, config2) {
  const full = { ...iss, path: iss.path ?? [] };
  if (!iss.message) {
    const message = unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
    full.message = message;
  }
  delete full.inst;
  delete full.continue;
  if (!ctx?.reportInput) {
    delete full.input;
  }
  return full;
}
function getSizableOrigin(input) {
  if (input instanceof Set)
    return "set";
  if (input instanceof Map)
    return "map";
  if (input instanceof File)
    return "file";
  return "unknown";
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function cleanEnum(obj) {
  return Object.entries(obj).filter(([k, _]) => {
    return Number.isNaN(Number.parseInt(k, 10));
  }).map((el) => el[1]);
}
var captureStackTrace, allowsEval, getParsedType2, propertyKeyTypes, primitiveTypes, NUMBER_FORMAT_RANGES, BIGINT_FORMAT_RANGES, Class;
var init_util2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/util.js"() {
    captureStackTrace = Error.captureStackTrace ? Error.captureStackTrace : (..._args) => {
    };
    allowsEval = cached(() => {
      if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
        return false;
      }
      try {
        const F = Function;
        new F("");
        return true;
      } catch (_) {
        return false;
      }
    });
    getParsedType2 = (data) => {
      const t = typeof data;
      switch (t) {
        case "undefined":
          return "undefined";
        case "string":
          return "string";
        case "number":
          return Number.isNaN(data) ? "nan" : "number";
        case "boolean":
          return "boolean";
        case "function":
          return "function";
        case "bigint":
          return "bigint";
        case "symbol":
          return "symbol";
        case "object":
          if (Array.isArray(data)) {
            return "array";
          }
          if (data === null) {
            return "null";
          }
          if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
            return "promise";
          }
          if (typeof Map !== "undefined" && data instanceof Map) {
            return "map";
          }
          if (typeof Set !== "undefined" && data instanceof Set) {
            return "set";
          }
          if (typeof Date !== "undefined" && data instanceof Date) {
            return "date";
          }
          if (typeof File !== "undefined" && data instanceof File) {
            return "file";
          }
          return "object";
        default:
          throw new Error(`Unknown data type: ${t}`);
      }
    };
    propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
    primitiveTypes = /* @__PURE__ */ new Set(["string", "number", "bigint", "boolean", "symbol", "undefined"]);
    NUMBER_FORMAT_RANGES = {
      safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
      int32: [-2147483648, 2147483647],
      uint32: [0, 4294967295],
      float32: [-34028234663852886e22, 34028234663852886e22],
      float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
    };
    BIGINT_FORMAT_RANGES = {
      int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
      uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
    };
    Class = class {
      constructor(..._args) {
      }
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/errors.js
function flattenError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error2.issues) {
    if (sub.path.length > 0) {
      fieldErrors[sub.path[0]] = fieldErrors[sub.path[0]] || [];
      fieldErrors[sub.path[0]].push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error2, _mapper) {
  const mapper = _mapper || function(issue2) {
    return issue2.message;
  };
  const fieldErrors = { _errors: [] };
  const processError = (error3) => {
    for (const issue2 of error3.issues) {
      if (issue2.code === "invalid_union" && issue2.errors.length) {
        issue2.errors.map((issues) => processError({ issues }));
      } else if (issue2.code === "invalid_key") {
        processError({ issues: issue2.issues });
      } else if (issue2.code === "invalid_element") {
        processError({ issues: issue2.issues });
      } else if (issue2.path.length === 0) {
        fieldErrors._errors.push(mapper(issue2));
      } else {
        let curr = fieldErrors;
        let i = 0;
        while (i < issue2.path.length) {
          const el = issue2.path[i];
          const terminal = i === issue2.path.length - 1;
          if (!terminal) {
            curr[el] = curr[el] || { _errors: [] };
          } else {
            curr[el] = curr[el] || { _errors: [] };
            curr[el]._errors.push(mapper(issue2));
          }
          curr = curr[el];
          i++;
        }
      }
    }
  };
  processError(error2);
  return fieldErrors;
}
var initializer, $ZodError, $ZodRealError;
var init_errors2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/errors.js"() {
    init_core();
    init_util2();
    initializer = (inst, def) => {
      inst.name = "$ZodError";
      Object.defineProperty(inst, "_zod", {
        value: inst._zod,
        enumerable: false
      });
      Object.defineProperty(inst, "issues", {
        value: def,
        enumerable: false
      });
      Object.defineProperty(inst, "message", {
        get() {
          return JSON.stringify(def, jsonStringifyReplacer, 2);
        },
        enumerable: true
        // configurable: false,
      });
      Object.defineProperty(inst, "toString", {
        value: () => inst.message,
        enumerable: false
      });
    };
    $ZodError = $constructor("$ZodError", initializer);
    $ZodRealError = $constructor("$ZodError", initializer, { Parent: Error });
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/parse.js
var _parse, _parseAsync, _safeParse, safeParse, _safeParseAsync, safeParseAsync;
var init_parse = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/parse.js"() {
    init_core();
    init_errors2();
    init_util2();
    _parse = (_Err) => (schema, value, _ctx, _params) => {
      const ctx = _ctx ? Object.assign(_ctx, { async: false }) : { async: false };
      const result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise) {
        throw new $ZodAsyncError();
      }
      if (result.issues.length) {
        const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
        captureStackTrace(e, _params?.callee);
        throw e;
      }
      return result.value;
    };
    _parseAsync = (_Err) => async (schema, value, _ctx, params) => {
      const ctx = _ctx ? Object.assign(_ctx, { async: true }) : { async: true };
      let result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise)
        result = await result;
      if (result.issues.length) {
        const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
        captureStackTrace(e, params?.callee);
        throw e;
      }
      return result.value;
    };
    _safeParse = (_Err) => (schema, value, _ctx) => {
      const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
      const result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise) {
        throw new $ZodAsyncError();
      }
      return result.issues.length ? {
        success: false,
        error: new (_Err ?? $ZodError)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
      } : { success: true, data: result.value };
    };
    safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
    _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
      const ctx = _ctx ? Object.assign(_ctx, { async: true }) : { async: true };
      let result = schema._zod.run({ value, issues: [] }, ctx);
      if (result instanceof Promise)
        result = await result;
      return result.issues.length ? {
        success: false,
        error: new _Err(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
      } : { success: true, data: result.value };
    };
    safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/regexes.js
function emoji() {
  return new RegExp(_emoji, "u");
}
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const time3 = timeSource({ precision: args.precision });
  const opts = ["Z"];
  if (args.local)
    opts.push("");
  if (args.offset)
    opts.push(`([+-]\\d{2}:\\d{2})`);
  const timeRegex2 = `${time3}(?:${opts.join("|")})`;
  return new RegExp(`^${dateSource}T(?:${timeRegex2})$`);
}
var cuid, cuid2, ulid, xid, ksuid, nanoid, duration, guid, uuid, email, _emoji, ipv4, ipv6, cidrv4, cidrv6, base64, base64url, hostname, e164, dateSource, date, string, integer, number, boolean, _null, lowercase, uppercase;
var init_regexes = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/regexes.js"() {
    cuid = /^[cC][^\s-]{8,}$/;
    cuid2 = /^[0-9a-z]+$/;
    ulid = /^[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{26}$/;
    xid = /^[0-9a-vA-V]{20}$/;
    ksuid = /^[A-Za-z0-9]{27}$/;
    nanoid = /^[a-zA-Z0-9_-]{21}$/;
    duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
    guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
    uuid = (version2) => {
      if (!version2)
        return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000)$/;
      return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
    };
    email = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
    _emoji = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
    ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
    ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|::|([0-9a-fA-F]{1,4})?::([0-9a-fA-F]{1,4}:?){0,6})$/;
    cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
    cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|::|([0-9a-fA-F]{1,4})?::([0-9a-fA-F]{1,4}:?){0,6})\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
    base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
    base64url = /^[A-Za-z0-9_-]*$/;
    hostname = /^([a-zA-Z0-9-]+\.)*[a-zA-Z0-9-]+$/;
    e164 = /^\+(?:[0-9]){6,14}[0-9]$/;
    dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
    date = /* @__PURE__ */ new RegExp(`^${dateSource}$`);
    string = (params) => {
      const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
      return new RegExp(`^${regex}$`);
    };
    integer = /^\d+$/;
    number = /^-?\d+(?:\.\d+)?/i;
    boolean = /true|false/i;
    _null = /null/i;
    lowercase = /^[^A-Z]*$/;
    uppercase = /^[^a-z]*$/;
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/checks.js
var $ZodCheck, numericOriginMap, $ZodCheckLessThan, $ZodCheckGreaterThan, $ZodCheckMultipleOf, $ZodCheckNumberFormat, $ZodCheckMaxLength, $ZodCheckMinLength, $ZodCheckLengthEquals, $ZodCheckStringFormat, $ZodCheckRegex, $ZodCheckLowerCase, $ZodCheckUpperCase, $ZodCheckIncludes, $ZodCheckStartsWith, $ZodCheckEndsWith, $ZodCheckOverwrite;
var init_checks = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/checks.js"() {
    init_core();
    init_regexes();
    init_util2();
    $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
      var _a;
      inst._zod ?? (inst._zod = {});
      inst._zod.def = def;
      (_a = inst._zod).onattach ?? (_a.onattach = []);
    });
    numericOriginMap = {
      number: "number",
      bigint: "bigint",
      object: "date"
    };
    $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
      $ZodCheck.init(inst, def);
      const origin = numericOriginMap[typeof def.value];
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        const curr = (def.inclusive ? bag.maximum : bag.exclusiveMaximum) ?? Number.POSITIVE_INFINITY;
        if (def.value < curr) {
          if (def.inclusive)
            bag.maximum = def.value;
          else
            bag.exclusiveMaximum = def.value;
        }
      });
      inst._zod.check = (payload) => {
        if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
          return;
        }
        payload.issues.push({
          origin,
          code: "too_big",
          maximum: def.value,
          input: payload.value,
          inclusive: def.inclusive,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
      $ZodCheck.init(inst, def);
      const origin = numericOriginMap[typeof def.value];
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        const curr = (def.inclusive ? bag.minimum : bag.exclusiveMinimum) ?? Number.NEGATIVE_INFINITY;
        if (def.value > curr) {
          if (def.inclusive)
            bag.minimum = def.value;
          else
            bag.exclusiveMinimum = def.value;
        }
      });
      inst._zod.check = (payload) => {
        if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
          return;
        }
        payload.issues.push({
          origin,
          code: "too_small",
          minimum: def.value,
          input: payload.value,
          inclusive: def.inclusive,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
      $ZodCheck.init(inst, def);
      inst._zod.onattach.push((inst2) => {
        var _a;
        (_a = inst2._zod.bag).multipleOf ?? (_a.multipleOf = def.value);
      });
      inst._zod.check = (payload) => {
        if (typeof payload.value !== typeof def.value)
          throw new Error("Cannot mix number and bigint in multiple_of check.");
        const isMultiple = typeof payload.value === "bigint" ? payload.value % def.value === BigInt(0) : floatSafeRemainder2(payload.value, def.value) === 0;
        if (isMultiple)
          return;
        payload.issues.push({
          origin: typeof payload.value,
          code: "not_multiple_of",
          divisor: def.value,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
      $ZodCheck.init(inst, def);
      def.format = def.format || "float64";
      const isInt = def.format?.includes("int");
      const origin = isInt ? "int" : "number";
      const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.format = def.format;
        bag.minimum = minimum;
        bag.maximum = maximum;
        if (isInt)
          bag.pattern = integer;
      });
      inst._zod.check = (payload) => {
        const input = payload.value;
        if (isInt) {
          if (!Number.isInteger(input)) {
            payload.issues.push({
              expected: origin,
              format: def.format,
              code: "invalid_type",
              input,
              inst
            });
            return;
          }
          if (!Number.isSafeInteger(input)) {
            if (input > 0) {
              payload.issues.push({
                input,
                code: "too_big",
                maximum: Number.MAX_SAFE_INTEGER,
                note: "Integers must be within the safe integer range.",
                inst,
                origin,
                continue: !def.abort
              });
            } else {
              payload.issues.push({
                input,
                code: "too_small",
                minimum: Number.MIN_SAFE_INTEGER,
                note: "Integers must be within the safe integer range.",
                inst,
                origin,
                continue: !def.abort
              });
            }
            return;
          }
        }
        if (input < minimum) {
          payload.issues.push({
            origin: "number",
            input,
            code: "too_small",
            minimum,
            inclusive: true,
            inst,
            continue: !def.abort
          });
        }
        if (input > maximum) {
          payload.issues.push({
            origin: "number",
            input,
            code: "too_big",
            maximum,
            inst
          });
        }
      };
    });
    $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
      var _a;
      $ZodCheck.init(inst, def);
      (_a = inst._zod.def).when ?? (_a.when = (payload) => {
        const val = payload.value;
        return !nullish(val) && val.length !== void 0;
      });
      inst._zod.onattach.push((inst2) => {
        const curr = inst2._zod.bag.maximum ?? Number.POSITIVE_INFINITY;
        if (def.maximum < curr)
          inst2._zod.bag.maximum = def.maximum;
      });
      inst._zod.check = (payload) => {
        const input = payload.value;
        const length = input.length;
        if (length <= def.maximum)
          return;
        const origin = getLengthableOrigin(input);
        payload.issues.push({
          origin,
          code: "too_big",
          maximum: def.maximum,
          inclusive: true,
          input,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
      var _a;
      $ZodCheck.init(inst, def);
      (_a = inst._zod.def).when ?? (_a.when = (payload) => {
        const val = payload.value;
        return !nullish(val) && val.length !== void 0;
      });
      inst._zod.onattach.push((inst2) => {
        const curr = inst2._zod.bag.minimum ?? Number.NEGATIVE_INFINITY;
        if (def.minimum > curr)
          inst2._zod.bag.minimum = def.minimum;
      });
      inst._zod.check = (payload) => {
        const input = payload.value;
        const length = input.length;
        if (length >= def.minimum)
          return;
        const origin = getLengthableOrigin(input);
        payload.issues.push({
          origin,
          code: "too_small",
          minimum: def.minimum,
          inclusive: true,
          input,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
      var _a;
      $ZodCheck.init(inst, def);
      (_a = inst._zod.def).when ?? (_a.when = (payload) => {
        const val = payload.value;
        return !nullish(val) && val.length !== void 0;
      });
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.minimum = def.length;
        bag.maximum = def.length;
        bag.length = def.length;
      });
      inst._zod.check = (payload) => {
        const input = payload.value;
        const length = input.length;
        if (length === def.length)
          return;
        const origin = getLengthableOrigin(input);
        const tooBig = length > def.length;
        payload.issues.push({
          origin,
          ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
          inclusive: true,
          exact: true,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
      var _a, _b;
      $ZodCheck.init(inst, def);
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.format = def.format;
        if (def.pattern) {
          bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
          bag.patterns.add(def.pattern);
        }
      });
      if (def.pattern)
        (_a = inst._zod).check ?? (_a.check = (payload) => {
          def.pattern.lastIndex = 0;
          if (def.pattern.test(payload.value))
            return;
          payload.issues.push({
            origin: "string",
            code: "invalid_format",
            format: def.format,
            input: payload.value,
            ...def.pattern ? { pattern: def.pattern.toString() } : {},
            inst,
            continue: !def.abort
          });
        });
      else
        (_b = inst._zod).check ?? (_b.check = () => {
        });
    });
    $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
      $ZodCheckStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        def.pattern.lastIndex = 0;
        if (def.pattern.test(payload.value))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "regex",
          input: payload.value,
          pattern: def.pattern.toString(),
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
      def.pattern ?? (def.pattern = lowercase);
      $ZodCheckStringFormat.init(inst, def);
    });
    $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
      def.pattern ?? (def.pattern = uppercase);
      $ZodCheckStringFormat.init(inst, def);
    });
    $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
      $ZodCheck.init(inst, def);
      const escapedRegex = escapeRegex(def.includes);
      const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position}}${escapedRegex}` : escapedRegex);
      def.pattern = pattern;
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
        bag.patterns.add(pattern);
      });
      inst._zod.check = (payload) => {
        if (payload.value.includes(def.includes, def.position))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "includes",
          includes: def.includes,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
      $ZodCheck.init(inst, def);
      const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
      def.pattern ?? (def.pattern = pattern);
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
        bag.patterns.add(pattern);
      });
      inst._zod.check = (payload) => {
        if (payload.value.startsWith(def.prefix))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "starts_with",
          prefix: def.prefix,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
      $ZodCheck.init(inst, def);
      const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
      def.pattern ?? (def.pattern = pattern);
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
        bag.patterns.add(pattern);
      });
      inst._zod.check = (payload) => {
        if (payload.value.endsWith(def.suffix))
          return;
        payload.issues.push({
          origin: "string",
          code: "invalid_format",
          format: "ends_with",
          suffix: def.suffix,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
      $ZodCheck.init(inst, def);
      inst._zod.check = (payload) => {
        payload.value = def.tx(payload.value);
      };
    });
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/doc.js
var Doc;
var init_doc = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/doc.js"() {
    Doc = class {
      constructor(args = []) {
        this.content = [];
        this.indent = 0;
        if (this)
          this.args = args;
      }
      indented(fn) {
        this.indent += 1;
        fn(this);
        this.indent -= 1;
      }
      write(arg) {
        if (typeof arg === "function") {
          arg(this, { execution: "sync" });
          arg(this, { execution: "async" });
          return;
        }
        const content = arg;
        const lines = content.split("\n").filter((x) => x);
        const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
        const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
        for (const line of dedented) {
          this.content.push(line);
        }
      }
      compile() {
        const F = Function;
        const args = this?.args;
        const content = this?.content ?? [``];
        const lines = [...content.map((x) => `  ${x}`)];
        return new F(...args, lines.join("\n"));
      }
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/versions.js
var version;
var init_versions2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/versions.js"() {
    version = {
      major: 4,
      minor: 0,
      patch: 0
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/schemas.js
function isValidBase64(data) {
  if (data === "")
    return true;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
function isValidBase64URL(data) {
  if (!base64url.test(data))
    return false;
  const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
  return isValidBase64(padded);
}
function isValidJWT2(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
function handleObjectResult(result, final, key) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(key, result.issues));
  }
  final.value[key] = result.value;
}
function handleOptionalObjectResult(result, final, key, input) {
  if (result.issues.length) {
    if (input[key] === void 0) {
      if (key in input) {
        final.value[key] = void 0;
      } else {
        final.value[key] = result.value;
      }
    } else {
      final.issues.push(...prefixIssues(key, result.issues));
    }
  } else if (result.value === void 0) {
    if (key in input)
      final.value[key] = void 0;
  } else {
    final.value[key] = result.value;
  }
}
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
function mergeValues2(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues2(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues2(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  if (left.issues.length) {
    result.issues.push(...left.issues);
  }
  if (right.issues.length) {
    result.issues.push(...right.issues);
  }
  if (aborted(result))
    return result;
  const merged = mergeValues2(left.value, right.value);
  if (!merged.valid) {
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
function handleDefaultResult(payload, def) {
  if (payload.value === void 0) {
    payload.value = def.defaultValue;
  }
  return payload;
}
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === void 0) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
function handlePipeResult(left, def, ctx) {
  if (aborted(left)) {
    return left;
  }
  return def.out._zod.run({ value: left.value, issues: left.issues }, ctx);
}
function handleReadonlyResult(payload) {
  payload.value = Object.freeze(payload.value);
  return payload;
}
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      // incorporates params.error into issue reporting
      path: [...inst._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !inst._zod.def.abort
      // params: inst._zod.def.params,
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}
var $ZodType, $ZodString, $ZodStringFormat, $ZodGUID, $ZodUUID, $ZodEmail, $ZodURL, $ZodEmoji, $ZodNanoID, $ZodCUID, $ZodCUID2, $ZodULID, $ZodXID, $ZodKSUID, $ZodISODateTime, $ZodISODate, $ZodISOTime, $ZodISODuration, $ZodIPv4, $ZodIPv6, $ZodCIDRv4, $ZodCIDRv6, $ZodBase64, $ZodBase64URL, $ZodE164, $ZodJWT, $ZodNumber, $ZodNumberFormat, $ZodBoolean, $ZodNull, $ZodUnknown, $ZodNever, $ZodArray, $ZodObject, $ZodUnion, $ZodIntersection, $ZodRecord, $ZodEnum, $ZodLiteral, $ZodTransform, $ZodOptional, $ZodNullable, $ZodDefault, $ZodPrefault, $ZodNonOptional, $ZodCatch, $ZodPipe, $ZodReadonly, $ZodCustom;
var init_schemas = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/schemas.js"() {
    init_checks();
    init_core();
    init_doc();
    init_parse();
    init_regexes();
    init_util2();
    init_versions2();
    init_util2();
    $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
      var _a;
      inst ?? (inst = {});
      inst._zod.def = def;
      inst._zod.bag = inst._zod.bag || {};
      inst._zod.version = version;
      const checks = [...inst._zod.def.checks ?? []];
      if (inst._zod.traits.has("$ZodCheck")) {
        checks.unshift(inst);
      }
      for (const ch of checks) {
        for (const fn of ch._zod.onattach) {
          fn(inst);
        }
      }
      if (checks.length === 0) {
        (_a = inst._zod).deferred ?? (_a.deferred = []);
        inst._zod.deferred?.push(() => {
          inst._zod.run = inst._zod.parse;
        });
      } else {
        const runChecks = (payload, checks2, ctx) => {
          let isAborted2 = aborted(payload);
          let asyncResult;
          for (const ch of checks2) {
            if (ch._zod.def.when) {
              const shouldRun = ch._zod.def.when(payload);
              if (!shouldRun)
                continue;
            } else if (isAborted2) {
              continue;
            }
            const currLen = payload.issues.length;
            const _ = ch._zod.check(payload);
            if (_ instanceof Promise && ctx?.async === false) {
              throw new $ZodAsyncError();
            }
            if (asyncResult || _ instanceof Promise) {
              asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
                await _;
                const nextLen = payload.issues.length;
                if (nextLen === currLen)
                  return;
                if (!isAborted2)
                  isAborted2 = aborted(payload, currLen);
              });
            } else {
              const nextLen = payload.issues.length;
              if (nextLen === currLen)
                continue;
              if (!isAborted2)
                isAborted2 = aborted(payload, currLen);
            }
          }
          if (asyncResult) {
            return asyncResult.then(() => {
              return payload;
            });
          }
          return payload;
        };
        inst._zod.run = (payload, ctx) => {
          const result = inst._zod.parse(payload, ctx);
          if (result instanceof Promise) {
            if (ctx.async === false)
              throw new $ZodAsyncError();
            return result.then((result2) => runChecks(result2, checks, ctx));
          }
          return runChecks(result, checks, ctx);
        };
      }
      inst["~standard"] = {
        validate: (value) => {
          try {
            const r = safeParse(inst, value);
            return r.success ? { value: r.data } : { issues: r.error?.issues };
          } catch (_) {
            return safeParseAsync(inst, value).then((r) => r.success ? { value: r.data } : { issues: r.error?.issues });
          }
        },
        vendor: "zod",
        version: 1
      };
    });
    $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = [...inst?._zod.bag?.patterns ?? []].pop() ?? string(inst._zod.bag);
      inst._zod.parse = (payload, _) => {
        if (def.coerce)
          try {
            payload.value = String(payload.value);
          } catch (_2) {
          }
        if (typeof payload.value === "string")
          return payload;
        payload.issues.push({
          expected: "string",
          code: "invalid_type",
          input: payload.value,
          inst
        });
        return payload;
      };
    });
    $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
      $ZodCheckStringFormat.init(inst, def);
      $ZodString.init(inst, def);
    });
    $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
      def.pattern ?? (def.pattern = guid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
      if (def.version) {
        const versionMap = {
          v1: 1,
          v2: 2,
          v3: 3,
          v4: 4,
          v5: 5,
          v6: 6,
          v7: 7,
          v8: 8
        };
        const v = versionMap[def.version];
        if (v === void 0)
          throw new Error(`Invalid UUID version: "${def.version}"`);
        def.pattern ?? (def.pattern = uuid(v));
      } else
        def.pattern ?? (def.pattern = uuid());
      $ZodStringFormat.init(inst, def);
    });
    $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
      def.pattern ?? (def.pattern = email);
      $ZodStringFormat.init(inst, def);
    });
    $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        try {
          const orig = payload.value;
          const url2 = new URL(orig);
          const href = url2.href;
          if (def.hostname) {
            def.hostname.lastIndex = 0;
            if (!def.hostname.test(url2.hostname)) {
              payload.issues.push({
                code: "invalid_format",
                format: "url",
                note: "Invalid hostname",
                pattern: hostname.source,
                input: payload.value,
                inst,
                continue: !def.abort
              });
            }
          }
          if (def.protocol) {
            def.protocol.lastIndex = 0;
            if (!def.protocol.test(url2.protocol.endsWith(":") ? url2.protocol.slice(0, -1) : url2.protocol)) {
              payload.issues.push({
                code: "invalid_format",
                format: "url",
                note: "Invalid protocol",
                pattern: def.protocol.source,
                input: payload.value,
                inst,
                continue: !def.abort
              });
            }
          }
          if (!orig.endsWith("/") && href.endsWith("/")) {
            payload.value = href.slice(0, -1);
          } else {
            payload.value = href;
          }
          return;
        } catch (_) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
      def.pattern ?? (def.pattern = emoji());
      $ZodStringFormat.init(inst, def);
    });
    $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
      def.pattern ?? (def.pattern = nanoid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
      def.pattern ?? (def.pattern = cuid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
      def.pattern ?? (def.pattern = cuid2);
      $ZodStringFormat.init(inst, def);
    });
    $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
      def.pattern ?? (def.pattern = ulid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
      def.pattern ?? (def.pattern = xid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
      def.pattern ?? (def.pattern = ksuid);
      $ZodStringFormat.init(inst, def);
    });
    $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
      def.pattern ?? (def.pattern = datetime(def));
      $ZodStringFormat.init(inst, def);
    });
    $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
      def.pattern ?? (def.pattern = date);
      $ZodStringFormat.init(inst, def);
    });
    $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
      def.pattern ?? (def.pattern = time(def));
      $ZodStringFormat.init(inst, def);
    });
    $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
      def.pattern ?? (def.pattern = duration);
      $ZodStringFormat.init(inst, def);
    });
    $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
      def.pattern ?? (def.pattern = ipv4);
      $ZodStringFormat.init(inst, def);
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.format = `ipv4`;
      });
    });
    $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
      def.pattern ?? (def.pattern = ipv6);
      $ZodStringFormat.init(inst, def);
      inst._zod.onattach.push((inst2) => {
        const bag = inst2._zod.bag;
        bag.format = `ipv6`;
      });
      inst._zod.check = (payload) => {
        try {
          new URL(`http://[${payload.value}]`);
        } catch {
          payload.issues.push({
            code: "invalid_format",
            format: "ipv6",
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
      def.pattern ?? (def.pattern = cidrv4);
      $ZodStringFormat.init(inst, def);
    });
    $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
      def.pattern ?? (def.pattern = cidrv6);
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        const [address, prefix] = payload.value.split("/");
        try {
          if (!prefix)
            throw new Error();
          const prefixNum = Number(prefix);
          if (`${prefixNum}` !== prefix)
            throw new Error();
          if (prefixNum < 0 || prefixNum > 128)
            throw new Error();
          new URL(`http://[${address}]`);
        } catch {
          payload.issues.push({
            code: "invalid_format",
            format: "cidrv6",
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      };
    });
    $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
      def.pattern ?? (def.pattern = base64);
      $ZodStringFormat.init(inst, def);
      inst._zod.onattach.push((inst2) => {
        inst2._zod.bag.contentEncoding = "base64";
      });
      inst._zod.check = (payload) => {
        if (isValidBase64(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "base64",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
      def.pattern ?? (def.pattern = base64url);
      $ZodStringFormat.init(inst, def);
      inst._zod.onattach.push((inst2) => {
        inst2._zod.bag.contentEncoding = "base64url";
      });
      inst._zod.check = (payload) => {
        if (isValidBase64URL(payload.value))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "base64url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
      def.pattern ?? (def.pattern = e164);
      $ZodStringFormat.init(inst, def);
    });
    $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      inst._zod.check = (payload) => {
        if (isValidJWT2(payload.value, def.alg))
          return;
        payload.issues.push({
          code: "invalid_format",
          format: "jwt",
          input: payload.value,
          inst,
          continue: !def.abort
        });
      };
    });
    $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = inst._zod.bag.pattern ?? number;
      inst._zod.parse = (payload, _ctx) => {
        if (def.coerce)
          try {
            payload.value = Number(payload.value);
          } catch (_) {
          }
        const input = payload.value;
        if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
          return payload;
        }
        const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? "Infinity" : void 0 : void 0;
        payload.issues.push({
          expected: "number",
          code: "invalid_type",
          input,
          inst,
          ...received ? { received } : {}
        });
        return payload;
      };
    });
    $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
      $ZodCheckNumberFormat.init(inst, def);
      $ZodNumber.init(inst, def);
    });
    $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = boolean;
      inst._zod.parse = (payload, _ctx) => {
        if (def.coerce)
          try {
            payload.value = Boolean(payload.value);
          } catch (_) {
          }
        const input = payload.value;
        if (typeof input === "boolean")
          return payload;
        payload.issues.push({
          expected: "boolean",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.pattern = _null;
      inst._zod.values = /* @__PURE__ */ new Set([null]);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (input === null)
          return payload;
        payload.issues.push({
          expected: "null",
          code: "invalid_type",
          input,
          inst
        });
        return payload;
      };
    });
    $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload) => payload;
    });
    $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        payload.issues.push({
          expected: "never",
          code: "invalid_type",
          input: payload.value,
          inst
        });
        return payload;
      };
    });
    $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!Array.isArray(input)) {
          payload.issues.push({
            expected: "array",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        payload.value = Array(input.length);
        const proms = [];
        for (let i = 0; i < input.length; i++) {
          const item = input[i];
          const result = def.element._zod.run({
            value: item,
            issues: []
          }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
          } else {
            handleArrayResult(result, payload, i);
          }
        }
        if (proms.length) {
          return Promise.all(proms).then(() => payload);
        }
        return payload;
      };
    });
    $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
      $ZodType.init(inst, def);
      const _normalized = cached(() => {
        const keys = Object.keys(def.shape);
        for (const k of keys) {
          if (!(def.shape[k] instanceof $ZodType)) {
            throw new Error(`Invalid element at key "${k}": expected a Zod schema`);
          }
        }
        const okeys = optionalKeys(def.shape);
        return {
          shape: def.shape,
          keys,
          keySet: new Set(keys),
          numKeys: keys.length,
          optionalKeys: new Set(okeys)
        };
      });
      defineLazy(inst._zod, "propValues", () => {
        const shape = def.shape;
        const propValues = {};
        for (const key in shape) {
          const field = shape[key]._zod;
          if (field.values) {
            propValues[key] ?? (propValues[key] = /* @__PURE__ */ new Set());
            for (const v of field.values)
              propValues[key].add(v);
          }
        }
        return propValues;
      });
      const generateFastpass = (shape) => {
        const doc = new Doc(["shape", "payload", "ctx"]);
        const normalized = _normalized.value;
        const parseStr = (key) => {
          const k = esc(key);
          return `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
        };
        doc.write(`const input = payload.value;`);
        const ids = /* @__PURE__ */ Object.create(null);
        let counter = 0;
        for (const key of normalized.keys) {
          ids[key] = `key_${counter++}`;
        }
        doc.write(`const newResult = {}`);
        for (const key of normalized.keys) {
          if (normalized.optionalKeys.has(key)) {
            const id = ids[key];
            doc.write(`const ${id} = ${parseStr(key)};`);
            const k = esc(key);
            doc.write(`
        if (${id}.issues.length) {
          if (input[${k}] === undefined) {
            if (${k} in input) {
              newResult[${k}] = undefined;
            }
          } else {
            payload.issues = payload.issues.concat(
              ${id}.issues.map((iss) => ({
                ...iss,
                path: iss.path ? [${k}, ...iss.path] : [${k}],
              }))
            );
          }
        } else if (${id}.value === undefined) {
          if (${k} in input) newResult[${k}] = undefined;
        } else {
          newResult[${k}] = ${id}.value;
        }
        `);
          } else {
            const id = ids[key];
            doc.write(`const ${id} = ${parseStr(key)};`);
            doc.write(`
          if (${id}.issues.length) payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
            ...iss,
            path: iss.path ? [${esc(key)}, ...iss.path] : [${esc(key)}]
          })));`);
            doc.write(`newResult[${esc(key)}] = ${id}.value`);
          }
        }
        doc.write(`payload.value = newResult;`);
        doc.write(`return payload;`);
        const fn = doc.compile();
        return (payload, ctx) => fn(shape, payload, ctx);
      };
      let fastpass;
      const isObject2 = isObject;
      const jit = !globalConfig.jitless;
      const allowsEval2 = allowsEval;
      const fastEnabled = jit && allowsEval2.value;
      const catchall = def.catchall;
      let value;
      inst._zod.parse = (payload, ctx) => {
        value ?? (value = _normalized.value);
        const input = payload.value;
        if (!isObject2(input)) {
          payload.issues.push({
            expected: "object",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        const proms = [];
        if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
          if (!fastpass)
            fastpass = generateFastpass(def.shape);
          payload = fastpass(payload, ctx);
        } else {
          payload.value = {};
          const shape = value.shape;
          for (const key of value.keys) {
            const el = shape[key];
            const r = el._zod.run({ value: input[key], issues: [] }, ctx);
            const isOptional = el._zod.optin === "optional" && el._zod.optout === "optional";
            if (r instanceof Promise) {
              proms.push(r.then((r2) => isOptional ? handleOptionalObjectResult(r2, payload, key, input) : handleObjectResult(r2, payload, key)));
            } else if (isOptional) {
              handleOptionalObjectResult(r, payload, key, input);
            } else {
              handleObjectResult(r, payload, key);
            }
          }
        }
        if (!catchall) {
          return proms.length ? Promise.all(proms).then(() => payload) : payload;
        }
        const unrecognized = [];
        const keySet = value.keySet;
        const _catchall = catchall._zod;
        const t = _catchall.def.type;
        for (const key of Object.keys(input)) {
          if (keySet.has(key))
            continue;
          if (t === "never") {
            unrecognized.push(key);
            continue;
          }
          const r = _catchall.run({ value: input[key], issues: [] }, ctx);
          if (r instanceof Promise) {
            proms.push(r.then((r2) => handleObjectResult(r2, payload, key)));
          } else {
            handleObjectResult(r, payload, key);
          }
        }
        if (unrecognized.length) {
          payload.issues.push({
            code: "unrecognized_keys",
            keys: unrecognized,
            input,
            inst
          });
        }
        if (!proms.length)
          return payload;
        return Promise.all(proms).then(() => {
          return payload;
        });
      };
    });
    $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazy(inst._zod, "optin", () => def.options.some((o) => o._zod.optin === "optional") ? "optional" : void 0);
      defineLazy(inst._zod, "optout", () => def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
      defineLazy(inst._zod, "values", () => {
        if (def.options.every((o) => o._zod.values)) {
          return new Set(def.options.flatMap((option) => Array.from(option._zod.values)));
        }
        return void 0;
      });
      defineLazy(inst._zod, "pattern", () => {
        if (def.options.every((o) => o._zod.pattern)) {
          const patterns = def.options.map((o) => o._zod.pattern);
          return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
        }
        return void 0;
      });
      inst._zod.parse = (payload, ctx) => {
        let async = false;
        const results = [];
        for (const option of def.options) {
          const result = option._zod.run({
            value: payload.value,
            issues: []
          }, ctx);
          if (result instanceof Promise) {
            results.push(result);
            async = true;
          } else {
            if (result.issues.length === 0)
              return result;
            results.push(result);
          }
        }
        if (!async)
          return handleUnionResults(results, payload, inst, ctx);
        return Promise.all(results).then((results2) => {
          return handleUnionResults(results2, payload, inst, ctx);
        });
      };
    });
    $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        const left = def.left._zod.run({ value: input, issues: [] }, ctx);
        const right = def.right._zod.run({ value: input, issues: [] }, ctx);
        const async = left instanceof Promise || right instanceof Promise;
        if (async) {
          return Promise.all([left, right]).then(([left2, right2]) => {
            return handleIntersectionResults(payload, left2, right2);
          });
        }
        return handleIntersectionResults(payload, left, right);
      };
    });
    $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, ctx) => {
        const input = payload.value;
        if (!isPlainObject(input)) {
          payload.issues.push({
            expected: "record",
            code: "invalid_type",
            input,
            inst
          });
          return payload;
        }
        const proms = [];
        if (def.keyType._zod.values) {
          const values2 = def.keyType._zod.values;
          payload.value = {};
          for (const key of values2) {
            if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
              const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
              if (result instanceof Promise) {
                proms.push(result.then((result2) => {
                  if (result2.issues.length) {
                    payload.issues.push(...prefixIssues(key, result2.issues));
                  }
                  payload.value[key] = result2.value;
                }));
              } else {
                if (result.issues.length) {
                  payload.issues.push(...prefixIssues(key, result.issues));
                }
                payload.value[key] = result.value;
              }
            }
          }
          let unrecognized;
          for (const key in input) {
            if (!values2.has(key)) {
              unrecognized = unrecognized ?? [];
              unrecognized.push(key);
            }
          }
          if (unrecognized && unrecognized.length > 0) {
            payload.issues.push({
              code: "unrecognized_keys",
              input,
              inst,
              keys: unrecognized
            });
          }
        } else {
          payload.value = {};
          for (const key of Reflect.ownKeys(input)) {
            if (key === "__proto__")
              continue;
            const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
            if (keyResult instanceof Promise) {
              throw new Error("Async schemas not supported in object keys currently");
            }
            if (keyResult.issues.length) {
              payload.issues.push({
                origin: "record",
                code: "invalid_key",
                issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
                input: key,
                path: [key],
                inst
              });
              payload.value[keyResult.value] = keyResult.value;
              continue;
            }
            const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
            if (result instanceof Promise) {
              proms.push(result.then((result2) => {
                if (result2.issues.length) {
                  payload.issues.push(...prefixIssues(key, result2.issues));
                }
                payload.value[keyResult.value] = result2.value;
              }));
            } else {
              if (result.issues.length) {
                payload.issues.push(...prefixIssues(key, result.issues));
              }
              payload.value[keyResult.value] = result.value;
            }
          }
        }
        if (proms.length) {
          return Promise.all(proms).then(() => payload);
        }
        return payload;
      };
    });
    $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
      $ZodType.init(inst, def);
      const values2 = getEnumValues(def.entries);
      inst._zod.values = new Set(values2);
      inst._zod.pattern = new RegExp(`^(${values2.filter((k) => propertyKeyTypes.has(typeof k)).map((o) => typeof o === "string" ? escapeRegex(o) : o.toString()).join("|")})$`);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (inst._zod.values.has(input)) {
          return payload;
        }
        payload.issues.push({
          code: "invalid_value",
          values: values2,
          input,
          inst
        });
        return payload;
      };
    });
    $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.values = new Set(def.values);
      inst._zod.pattern = new RegExp(`^(${def.values.map((o) => typeof o === "string" ? escapeRegex(o) : o ? o.toString() : String(o)).join("|")})$`);
      inst._zod.parse = (payload, _ctx) => {
        const input = payload.value;
        if (inst._zod.values.has(input)) {
          return payload;
        }
        payload.issues.push({
          code: "invalid_value",
          values: def.values,
          input,
          inst
        });
        return payload;
      };
    });
    $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        const _out = def.transform(payload.value, payload);
        if (_ctx.async) {
          const output = _out instanceof Promise ? _out : Promise.resolve(_out);
          return output.then((output2) => {
            payload.value = output2;
            return payload;
          });
        }
        if (_out instanceof Promise) {
          throw new $ZodAsyncError();
        }
        payload.value = _out;
        return payload;
      };
    });
    $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "optional";
      inst._zod.optout = "optional";
      defineLazy(inst._zod, "values", () => {
        return def.innerType._zod.values ? /* @__PURE__ */ new Set([...def.innerType._zod.values, void 0]) : void 0;
      });
      defineLazy(inst._zod, "pattern", () => {
        const pattern = def.innerType._zod.pattern;
        return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
      });
      inst._zod.parse = (payload, ctx) => {
        if (def.innerType._zod.optin === "optional") {
          return def.innerType._zod.run(payload, ctx);
        }
        if (payload.value === void 0) {
          return payload;
        }
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazy(inst._zod, "optin", () => def.innerType._zod.optin);
      defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
      defineLazy(inst._zod, "pattern", () => {
        const pattern = def.innerType._zod.pattern;
        return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
      });
      defineLazy(inst._zod, "values", () => {
        return def.innerType._zod.values ? /* @__PURE__ */ new Set([...def.innerType._zod.values, null]) : void 0;
      });
      inst._zod.parse = (payload, ctx) => {
        if (payload.value === null)
          return payload;
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "optional";
      defineLazy(inst._zod, "values", () => def.innerType._zod.values);
      inst._zod.parse = (payload, ctx) => {
        if (payload.value === void 0) {
          payload.value = def.defaultValue;
          return payload;
        }
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => handleDefaultResult(result2, def));
        }
        return handleDefaultResult(result, def);
      };
    });
    $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "optional";
      defineLazy(inst._zod, "values", () => def.innerType._zod.values);
      inst._zod.parse = (payload, ctx) => {
        if (payload.value === void 0) {
          payload.value = def.defaultValue;
        }
        return def.innerType._zod.run(payload, ctx);
      };
    });
    $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazy(inst._zod, "values", () => {
        const v = def.innerType._zod.values;
        return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
      });
      inst._zod.parse = (payload, ctx) => {
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => handleNonOptionalResult(result2, inst));
        }
        return handleNonOptionalResult(result, inst);
      };
    });
    $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
      $ZodType.init(inst, def);
      inst._zod.optin = "optional";
      defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
      defineLazy(inst._zod, "values", () => def.innerType._zod.values);
      inst._zod.parse = (payload, ctx) => {
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then((result2) => {
            payload.value = result2.value;
            if (result2.issues.length) {
              payload.value = def.catchValue({
                ...payload,
                error: {
                  issues: result2.issues.map((iss) => finalizeIssue(iss, ctx, config()))
                },
                input: payload.value
              });
              payload.issues = [];
            }
            return payload;
          });
        }
        payload.value = result.value;
        if (result.issues.length) {
          payload.value = def.catchValue({
            ...payload,
            error: {
              issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
            },
            input: payload.value
          });
          payload.issues = [];
        }
        return payload;
      };
    });
    $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazy(inst._zod, "values", () => def.in._zod.values);
      defineLazy(inst._zod, "optin", () => def.in._zod.optin);
      defineLazy(inst._zod, "optout", () => def.out._zod.optout);
      inst._zod.parse = (payload, ctx) => {
        const left = def.in._zod.run(payload, ctx);
        if (left instanceof Promise) {
          return left.then((left2) => handlePipeResult(left2, def, ctx));
        }
        return handlePipeResult(left, def, ctx);
      };
    });
    $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
      $ZodType.init(inst, def);
      defineLazy(inst._zod, "propValues", () => def.innerType._zod.propValues);
      defineLazy(inst._zod, "values", () => def.innerType._zod.values);
      defineLazy(inst._zod, "optin", () => def.innerType._zod.optin);
      defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
      inst._zod.parse = (payload, ctx) => {
        const result = def.innerType._zod.run(payload, ctx);
        if (result instanceof Promise) {
          return result.then(handleReadonlyResult);
        }
        return handleReadonlyResult(result);
      };
    });
    $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
      $ZodCheck.init(inst, def);
      $ZodType.init(inst, def);
      inst._zod.parse = (payload, _) => {
        return payload;
      };
      inst._zod.check = (payload) => {
        const input = payload.value;
        const r = def.fn(input);
        if (r instanceof Promise) {
          return r.then((r2) => handleRefineResult(r2, payload, input, inst));
        }
        handleRefineResult(r, payload, input, inst);
        return;
      };
    });
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/locales/en.js
function en_default2() {
  return {
    localeError: error()
  };
}
var parsedType, error;
var init_en2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/locales/en.js"() {
    init_util2();
    parsedType = (data) => {
      const t = typeof data;
      switch (t) {
        case "number": {
          return Number.isNaN(data) ? "NaN" : "number";
        }
        case "object": {
          if (Array.isArray(data)) {
            return "array";
          }
          if (data === null) {
            return "null";
          }
          if (Object.getPrototypeOf(data) !== Object.prototype && data.constructor) {
            return data.constructor.name;
          }
        }
      }
      return t;
    };
    error = () => {
      const Sizable = {
        string: { unit: "characters", verb: "to have" },
        file: { unit: "bytes", verb: "to have" },
        array: { unit: "items", verb: "to have" },
        set: { unit: "items", verb: "to have" }
      };
      function getSizing(origin) {
        return Sizable[origin] ?? null;
      }
      const Nouns = {
        regex: "input",
        email: "email address",
        url: "URL",
        emoji: "emoji",
        uuid: "UUID",
        uuidv4: "UUIDv4",
        uuidv6: "UUIDv6",
        nanoid: "nanoid",
        guid: "GUID",
        cuid: "cuid",
        cuid2: "cuid2",
        ulid: "ULID",
        xid: "XID",
        ksuid: "KSUID",
        datetime: "ISO datetime",
        date: "ISO date",
        time: "ISO time",
        duration: "ISO duration",
        ipv4: "IPv4 address",
        ipv6: "IPv6 address",
        cidrv4: "IPv4 range",
        cidrv6: "IPv6 range",
        base64: "base64-encoded string",
        base64url: "base64url-encoded string",
        json_string: "JSON string",
        e164: "E.164 number",
        jwt: "JWT",
        template_literal: "input"
      };
      return (issue2) => {
        switch (issue2.code) {
          case "invalid_type":
            return `Invalid input: expected ${issue2.expected}, received ${parsedType(issue2.input)}`;
          case "invalid_value":
            if (issue2.values.length === 1)
              return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
            return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
          case "too_big": {
            const adj = issue2.inclusive ? "<=" : "<";
            const sizing = getSizing(issue2.origin);
            if (sizing)
              return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
            return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
          }
          case "too_small": {
            const adj = issue2.inclusive ? ">=" : ">";
            const sizing = getSizing(issue2.origin);
            if (sizing) {
              return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
            }
            return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
          }
          case "invalid_format": {
            const _issue = issue2;
            if (_issue.format === "starts_with") {
              return `Invalid string: must start with "${_issue.prefix}"`;
            }
            if (_issue.format === "ends_with")
              return `Invalid string: must end with "${_issue.suffix}"`;
            if (_issue.format === "includes")
              return `Invalid string: must include "${_issue.includes}"`;
            if (_issue.format === "regex")
              return `Invalid string: must match pattern ${_issue.pattern}`;
            return `Invalid ${Nouns[_issue.format] ?? issue2.format}`;
          }
          case "not_multiple_of":
            return `Invalid number: must be a multiple of ${issue2.divisor}`;
          case "unrecognized_keys":
            return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
          case "invalid_key":
            return `Invalid key in ${issue2.origin}`;
          case "invalid_union":
            return "Invalid input";
          case "invalid_element":
            return `Invalid value in ${issue2.origin}`;
          default:
            return `Invalid input`;
        }
      };
    };
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/locales/index.js
var init_locales = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/locales/index.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/registries.js
function registry() {
  return new $ZodRegistry();
}
var $ZodRegistry, globalRegistry;
var init_registries = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/registries.js"() {
    $ZodRegistry = class {
      constructor() {
        this._map = /* @__PURE__ */ new Map();
        this._idmap = /* @__PURE__ */ new Map();
      }
      add(schema, ..._meta) {
        const meta = _meta[0];
        this._map.set(schema, meta);
        if (meta && typeof meta === "object" && "id" in meta) {
          if (this._idmap.has(meta.id)) {
            throw new Error(`ID ${meta.id} already exists in the registry`);
          }
          this._idmap.set(meta.id, schema);
        }
        return this;
      }
      clear() {
        this._map = /* @__PURE__ */ new Map();
        this._idmap = /* @__PURE__ */ new Map();
        return this;
      }
      remove(schema) {
        const meta = this._map.get(schema);
        if (meta && typeof meta === "object" && "id" in meta) {
          this._idmap.delete(meta.id);
        }
        this._map.delete(schema);
        return this;
      }
      get(schema) {
        const p = schema._zod.parent;
        if (p) {
          const pm = { ...this.get(p) ?? {} };
          delete pm.id;
          return { ...pm, ...this._map.get(schema) };
        }
        return this._map.get(schema);
      }
      has(schema) {
        return this._map.has(schema);
      }
    };
    globalRegistry = /* @__PURE__ */ registry();
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/api.js
function _string(Class2, params) {
  return new Class2({
    type: "string",
    ...normalizeParams(params)
  });
}
function _email(Class2, params) {
  return new Class2({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _guid(Class2, params) {
  return new Class2({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuidv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
function _uuidv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
function _uuidv7(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
function _url(Class2, params) {
  return new Class2({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _emoji2(Class2, params) {
  return new Class2({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _nanoid(Class2, params) {
  return new Class2({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid2(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ulid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _xid(Class2, params) {
  return new Class2({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ksuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64url(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _e164(Class2, params) {
  return new Class2({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _jwt(Class2, params) {
  return new Class2({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _isoDateTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDate(Class2, params) {
  return new Class2({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _isoTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDuration(Class2, params) {
  return new Class2({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _number(Class2, params) {
  return new Class2({
    type: "number",
    checks: [],
    ...normalizeParams(params)
  });
}
function _int(Class2, params) {
  return new Class2({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
function _boolean(Class2, params) {
  return new Class2({
    type: "boolean",
    ...normalizeParams(params)
  });
}
function _null2(Class2, params) {
  return new Class2({
    type: "null",
    ...normalizeParams(params)
  });
}
function _unknown(Class2) {
  return new Class2({
    type: "unknown"
  });
}
function _never(Class2, params) {
  return new Class2({
    type: "never",
    ...normalizeParams(params)
  });
}
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
function _normalize(form) {
  return _overwrite((input) => input.normalize(form));
}
function _trim() {
  return _overwrite((input) => input.trim());
}
function _toLowerCase() {
  return _overwrite((input) => input.toLowerCase());
}
function _toUpperCase() {
  return _overwrite((input) => input.toUpperCase());
}
function _array(Class2, element, params) {
  return new Class2({
    type: "array",
    element,
    // get element() {
    //   return element;
    // },
    ...normalizeParams(params)
  });
}
function _refine(Class2, fn, _params) {
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
var init_api = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/api.js"() {
    init_checks();
    init_util2();
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/function.js
var init_function = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/function.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/to-json-schema.js
var init_to_json_schema = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/to-json-schema.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/json-schema.js
var init_json_schema = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/json-schema.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/index.js
var init_core2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/core/index.js"() {
    init_core();
    init_parse();
    init_errors2();
    init_schemas();
    init_checks();
    init_versions2();
    init_util2();
    init_regexes();
    init_locales();
    init_registries();
    init_doc();
    init_function();
    init_api();
    init_to_json_schema();
    init_json_schema();
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/checks.js
var init_checks2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/checks.js"() {
    init_core2();
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/iso.js
var iso_exports = {};
__export(iso_exports, {
  ZodISODate: () => ZodISODate,
  ZodISODateTime: () => ZodISODateTime,
  ZodISODuration: () => ZodISODuration,
  ZodISOTime: () => ZodISOTime,
  date: () => date2,
  datetime: () => datetime2,
  duration: () => duration2,
  time: () => time2
});
function datetime2(params) {
  return _isoDateTime(ZodISODateTime, params);
}
function date2(params) {
  return _isoDate(ZodISODate, params);
}
function time2(params) {
  return _isoTime(ZodISOTime, params);
}
function duration2(params) {
  return _isoDuration(ZodISODuration, params);
}
var ZodISODateTime, ZodISODate, ZodISOTime, ZodISODuration;
var init_iso = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/iso.js"() {
    init_core2();
    init_schemas2();
    ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
      $ZodISODateTime.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
      $ZodISODate.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
      $ZodISOTime.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
      $ZodISODuration.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/errors.js
var initializer2, ZodError2, ZodRealError;
var init_errors3 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/errors.js"() {
    init_core2();
    init_core2();
    initializer2 = (inst, issues) => {
      $ZodError.init(inst, issues);
      inst.name = "ZodError";
      Object.defineProperties(inst, {
        format: {
          value: (mapper) => formatError(inst, mapper)
          // enumerable: false,
        },
        flatten: {
          value: (mapper) => flattenError(inst, mapper)
          // enumerable: false,
        },
        addIssue: {
          value: (issue2) => inst.issues.push(issue2)
          // enumerable: false,
        },
        addIssues: {
          value: (issues2) => inst.issues.push(...issues2)
          // enumerable: false,
        },
        isEmpty: {
          get() {
            return inst.issues.length === 0;
          }
          // enumerable: false,
        }
      });
    };
    ZodError2 = $constructor("ZodError", initializer2);
    ZodRealError = $constructor("ZodError", initializer2, {
      Parent: Error
    });
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/parse.js
var parse, parseAsync, safeParse2, safeParseAsync2;
var init_parse2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/parse.js"() {
    init_core2();
    init_errors3();
    parse = /* @__PURE__ */ _parse(ZodRealError);
    parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
    safeParse2 = /* @__PURE__ */ _safeParse(ZodRealError);
    safeParseAsync2 = /* @__PURE__ */ _safeParseAsync(ZodRealError);
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/schemas.js
function string2(params) {
  return _string(ZodString2, params);
}
function url(params) {
  return _url(ZodURL, params);
}
function number2(params) {
  return _number(ZodNumber2, params);
}
function int(params) {
  return _int(ZodNumberFormat, params);
}
function boolean2(params) {
  return _boolean(ZodBoolean2, params);
}
function _null3(params) {
  return _null2(ZodNull2, params);
}
function unknown() {
  return _unknown(ZodUnknown2);
}
function never(params) {
  return _never(ZodNever2, params);
}
function array(element, params) {
  return _array(ZodArray2, element, params);
}
function object(shape, params) {
  const def = {
    type: "object",
    get shape() {
      util_exports.assignProp(this, "shape", { ...shape });
      return this.shape;
    },
    ...util_exports.normalizeParams(params)
  };
  return new ZodObject2(def);
}
function looseObject(shape, params) {
  return new ZodObject2({
    type: "object",
    get shape() {
      util_exports.assignProp(this, "shape", { ...shape });
      return this.shape;
    },
    catchall: unknown(),
    ...util_exports.normalizeParams(params)
  });
}
function union(options, params) {
  return new ZodUnion2({
    type: "union",
    options,
    ...util_exports.normalizeParams(params)
  });
}
function intersection(left, right) {
  return new ZodIntersection2({
    type: "intersection",
    left,
    right
  });
}
function record(keyType, valueType, params) {
  return new ZodRecord2({
    type: "record",
    keyType,
    valueType,
    ...util_exports.normalizeParams(params)
  });
}
function _enum(values2, params) {
  const entries = Array.isArray(values2) ? Object.fromEntries(values2.map((v) => [v, v])) : values2;
  return new ZodEnum2({
    type: "enum",
    entries,
    ...util_exports.normalizeParams(params)
  });
}
function literal(value, params) {
  return new ZodLiteral2({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...util_exports.normalizeParams(params)
  });
}
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
function optional(innerType) {
  return new ZodOptional2({
    type: "optional",
    innerType
  });
}
function nullable(innerType) {
  return new ZodNullable2({
    type: "nullable",
    innerType
  });
}
function _default(innerType, defaultValue) {
  return new ZodDefault2({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : defaultValue;
    }
  });
}
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : defaultValue;
    }
  });
}
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...util_exports.normalizeParams(params)
  });
}
function _catch(innerType, catchValue) {
  return new ZodCatch2({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : () => catchValue
  });
}
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
    // ...util.normalizeParams(params),
  });
}
function readonly(innerType) {
  return new ZodReadonly2({
    type: "readonly",
    innerType
  });
}
function check(fn) {
  const ch = new $ZodCheck({
    check: "custom"
    // ...util.normalizeParams(params),
  });
  ch._zod.check = fn;
  return ch;
}
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn) {
  const ch = check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(util_exports.issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(util_exports.issue(_issue));
      }
    };
    return fn(payload.value, payload);
  });
  return ch;
}
function preprocess(fn, schema) {
  return pipe(transform(fn), schema);
}
var ZodType2, _ZodString, ZodString2, ZodStringFormat, ZodEmail, ZodGUID, ZodUUID, ZodURL, ZodEmoji, ZodNanoID, ZodCUID, ZodCUID2, ZodULID, ZodXID, ZodKSUID, ZodIPv4, ZodIPv6, ZodCIDRv4, ZodCIDRv6, ZodBase64, ZodBase64URL, ZodE164, ZodJWT, ZodNumber2, ZodNumberFormat, ZodBoolean2, ZodNull2, ZodUnknown2, ZodNever2, ZodArray2, ZodObject2, ZodUnion2, ZodIntersection2, ZodRecord2, ZodEnum2, ZodLiteral2, ZodTransform, ZodOptional2, ZodNullable2, ZodDefault2, ZodPrefault, ZodNonOptional, ZodCatch2, ZodPipe, ZodReadonly2, ZodCustom;
var init_schemas2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/schemas.js"() {
    init_core2();
    init_core2();
    init_checks2();
    init_iso();
    init_parse2();
    ZodType2 = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
      $ZodType.init(inst, def);
      inst.def = def;
      Object.defineProperty(inst, "_def", { value: def });
      inst.check = (...checks) => {
        return inst.clone(
          {
            ...def,
            checks: [
              ...def.checks ?? [],
              ...checks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
            ]
          }
          // { parent: true }
        );
      };
      inst.clone = (def2, params) => clone(inst, def2, params);
      inst.brand = () => inst;
      inst.register = ((reg, meta) => {
        reg.add(inst, meta);
        return inst;
      });
      inst.parse = (data, params) => parse(inst, data, params, { callee: inst.parse });
      inst.safeParse = (data, params) => safeParse2(inst, data, params);
      inst.parseAsync = async (data, params) => parseAsync(inst, data, params, { callee: inst.parseAsync });
      inst.safeParseAsync = async (data, params) => safeParseAsync2(inst, data, params);
      inst.spa = inst.safeParseAsync;
      inst.refine = (check2, params) => inst.check(refine(check2, params));
      inst.superRefine = (refinement) => inst.check(superRefine(refinement));
      inst.overwrite = (fn) => inst.check(_overwrite(fn));
      inst.optional = () => optional(inst);
      inst.nullable = () => nullable(inst);
      inst.nullish = () => optional(nullable(inst));
      inst.nonoptional = (params) => nonoptional(inst, params);
      inst.array = () => array(inst);
      inst.or = (arg) => union([inst, arg]);
      inst.and = (arg) => intersection(inst, arg);
      inst.transform = (tx) => pipe(inst, transform(tx));
      inst.default = (def2) => _default(inst, def2);
      inst.prefault = (def2) => prefault(inst, def2);
      inst.catch = (params) => _catch(inst, params);
      inst.pipe = (target) => pipe(inst, target);
      inst.readonly = () => readonly(inst);
      inst.describe = (description) => {
        const cl = inst.clone();
        globalRegistry.add(cl, { description });
        return cl;
      };
      Object.defineProperty(inst, "description", {
        get() {
          return globalRegistry.get(inst)?.description;
        },
        configurable: true
      });
      inst.meta = (...args) => {
        if (args.length === 0) {
          return globalRegistry.get(inst);
        }
        const cl = inst.clone();
        globalRegistry.add(cl, args[0]);
        return cl;
      };
      inst.isOptional = () => inst.safeParse(void 0).success;
      inst.isNullable = () => inst.safeParse(null).success;
      return inst;
    });
    _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
      $ZodString.init(inst, def);
      ZodType2.init(inst, def);
      const bag = inst._zod.bag;
      inst.format = bag.format ?? null;
      inst.minLength = bag.minimum ?? null;
      inst.maxLength = bag.maximum ?? null;
      inst.regex = (...args) => inst.check(_regex(...args));
      inst.includes = (...args) => inst.check(_includes(...args));
      inst.startsWith = (...args) => inst.check(_startsWith(...args));
      inst.endsWith = (...args) => inst.check(_endsWith(...args));
      inst.min = (...args) => inst.check(_minLength(...args));
      inst.max = (...args) => inst.check(_maxLength(...args));
      inst.length = (...args) => inst.check(_length(...args));
      inst.nonempty = (...args) => inst.check(_minLength(1, ...args));
      inst.lowercase = (params) => inst.check(_lowercase(params));
      inst.uppercase = (params) => inst.check(_uppercase(params));
      inst.trim = () => inst.check(_trim());
      inst.normalize = (...args) => inst.check(_normalize(...args));
      inst.toLowerCase = () => inst.check(_toLowerCase());
      inst.toUpperCase = () => inst.check(_toUpperCase());
    });
    ZodString2 = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
      $ZodString.init(inst, def);
      _ZodString.init(inst, def);
      inst.email = (params) => inst.check(_email(ZodEmail, params));
      inst.url = (params) => inst.check(_url(ZodURL, params));
      inst.jwt = (params) => inst.check(_jwt(ZodJWT, params));
      inst.emoji = (params) => inst.check(_emoji2(ZodEmoji, params));
      inst.guid = (params) => inst.check(_guid(ZodGUID, params));
      inst.uuid = (params) => inst.check(_uuid(ZodUUID, params));
      inst.uuidv4 = (params) => inst.check(_uuidv4(ZodUUID, params));
      inst.uuidv6 = (params) => inst.check(_uuidv6(ZodUUID, params));
      inst.uuidv7 = (params) => inst.check(_uuidv7(ZodUUID, params));
      inst.nanoid = (params) => inst.check(_nanoid(ZodNanoID, params));
      inst.guid = (params) => inst.check(_guid(ZodGUID, params));
      inst.cuid = (params) => inst.check(_cuid(ZodCUID, params));
      inst.cuid2 = (params) => inst.check(_cuid2(ZodCUID2, params));
      inst.ulid = (params) => inst.check(_ulid(ZodULID, params));
      inst.base64 = (params) => inst.check(_base64(ZodBase64, params));
      inst.base64url = (params) => inst.check(_base64url(ZodBase64URL, params));
      inst.xid = (params) => inst.check(_xid(ZodXID, params));
      inst.ksuid = (params) => inst.check(_ksuid(ZodKSUID, params));
      inst.ipv4 = (params) => inst.check(_ipv4(ZodIPv4, params));
      inst.ipv6 = (params) => inst.check(_ipv6(ZodIPv6, params));
      inst.cidrv4 = (params) => inst.check(_cidrv4(ZodCIDRv4, params));
      inst.cidrv6 = (params) => inst.check(_cidrv6(ZodCIDRv6, params));
      inst.e164 = (params) => inst.check(_e164(ZodE164, params));
      inst.datetime = (params) => inst.check(datetime2(params));
      inst.date = (params) => inst.check(date2(params));
      inst.time = (params) => inst.check(time2(params));
      inst.duration = (params) => inst.check(duration2(params));
    });
    ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
      $ZodStringFormat.init(inst, def);
      _ZodString.init(inst, def);
    });
    ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
      $ZodEmail.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
      $ZodGUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
      $ZodUUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
      $ZodURL.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
      $ZodEmoji.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
      $ZodNanoID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
      $ZodCUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
      $ZodCUID2.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
      $ZodULID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
      $ZodXID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
      $ZodKSUID.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
      $ZodIPv4.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
      $ZodIPv6.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
      $ZodCIDRv4.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
      $ZodCIDRv6.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
      $ZodBase64.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
      $ZodBase64URL.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
      $ZodE164.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
      $ZodJWT.init(inst, def);
      ZodStringFormat.init(inst, def);
    });
    ZodNumber2 = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
      $ZodNumber.init(inst, def);
      ZodType2.init(inst, def);
      inst.gt = (value, params) => inst.check(_gt(value, params));
      inst.gte = (value, params) => inst.check(_gte(value, params));
      inst.min = (value, params) => inst.check(_gte(value, params));
      inst.lt = (value, params) => inst.check(_lt(value, params));
      inst.lte = (value, params) => inst.check(_lte(value, params));
      inst.max = (value, params) => inst.check(_lte(value, params));
      inst.int = (params) => inst.check(int(params));
      inst.safe = (params) => inst.check(int(params));
      inst.positive = (params) => inst.check(_gt(0, params));
      inst.nonnegative = (params) => inst.check(_gte(0, params));
      inst.negative = (params) => inst.check(_lt(0, params));
      inst.nonpositive = (params) => inst.check(_lte(0, params));
      inst.multipleOf = (value, params) => inst.check(_multipleOf(value, params));
      inst.step = (value, params) => inst.check(_multipleOf(value, params));
      inst.finite = () => inst;
      const bag = inst._zod.bag;
      inst.minValue = Math.max(bag.minimum ?? Number.NEGATIVE_INFINITY, bag.exclusiveMinimum ?? Number.NEGATIVE_INFINITY) ?? null;
      inst.maxValue = Math.min(bag.maximum ?? Number.POSITIVE_INFINITY, bag.exclusiveMaximum ?? Number.POSITIVE_INFINITY) ?? null;
      inst.isInt = (bag.format ?? "").includes("int") || Number.isSafeInteger(bag.multipleOf ?? 0.5);
      inst.isFinite = true;
      inst.format = bag.format ?? null;
    });
    ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
      $ZodNumberFormat.init(inst, def);
      ZodNumber2.init(inst, def);
    });
    ZodBoolean2 = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
      $ZodBoolean.init(inst, def);
      ZodType2.init(inst, def);
    });
    ZodNull2 = /* @__PURE__ */ $constructor("ZodNull", (inst, def) => {
      $ZodNull.init(inst, def);
      ZodType2.init(inst, def);
    });
    ZodUnknown2 = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
      $ZodUnknown.init(inst, def);
      ZodType2.init(inst, def);
    });
    ZodNever2 = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
      $ZodNever.init(inst, def);
      ZodType2.init(inst, def);
    });
    ZodArray2 = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
      $ZodArray.init(inst, def);
      ZodType2.init(inst, def);
      inst.element = def.element;
      inst.min = (minLength, params) => inst.check(_minLength(minLength, params));
      inst.nonempty = (params) => inst.check(_minLength(1, params));
      inst.max = (maxLength, params) => inst.check(_maxLength(maxLength, params));
      inst.length = (len, params) => inst.check(_length(len, params));
      inst.unwrap = () => inst.element;
    });
    ZodObject2 = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
      $ZodObject.init(inst, def);
      ZodType2.init(inst, def);
      util_exports.defineLazy(inst, "shape", () => def.shape);
      inst.keyof = () => _enum(Object.keys(inst._zod.def.shape));
      inst.catchall = (catchall) => inst.clone({ ...inst._zod.def, catchall });
      inst.passthrough = () => inst.clone({ ...inst._zod.def, catchall: unknown() });
      inst.loose = () => inst.clone({ ...inst._zod.def, catchall: unknown() });
      inst.strict = () => inst.clone({ ...inst._zod.def, catchall: never() });
      inst.strip = () => inst.clone({ ...inst._zod.def, catchall: void 0 });
      inst.extend = (incoming) => {
        return util_exports.extend(inst, incoming);
      };
      inst.merge = (other) => util_exports.merge(inst, other);
      inst.pick = (mask) => util_exports.pick(inst, mask);
      inst.omit = (mask) => util_exports.omit(inst, mask);
      inst.partial = (...args) => util_exports.partial(ZodOptional2, inst, args[0]);
      inst.required = (...args) => util_exports.required(ZodNonOptional, inst, args[0]);
    });
    ZodUnion2 = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
      $ZodUnion.init(inst, def);
      ZodType2.init(inst, def);
      inst.options = def.options;
    });
    ZodIntersection2 = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
      $ZodIntersection.init(inst, def);
      ZodType2.init(inst, def);
    });
    ZodRecord2 = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
      $ZodRecord.init(inst, def);
      ZodType2.init(inst, def);
      inst.keyType = def.keyType;
      inst.valueType = def.valueType;
    });
    ZodEnum2 = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
      $ZodEnum.init(inst, def);
      ZodType2.init(inst, def);
      inst.enum = def.entries;
      inst.options = Object.values(def.entries);
      const keys = new Set(Object.keys(def.entries));
      inst.extract = (values2, params) => {
        const newEntries = {};
        for (const value of values2) {
          if (keys.has(value)) {
            newEntries[value] = def.entries[value];
          } else
            throw new Error(`Key ${value} not found in enum`);
        }
        return new ZodEnum2({
          ...def,
          checks: [],
          ...util_exports.normalizeParams(params),
          entries: newEntries
        });
      };
      inst.exclude = (values2, params) => {
        const newEntries = { ...def.entries };
        for (const value of values2) {
          if (keys.has(value)) {
            delete newEntries[value];
          } else
            throw new Error(`Key ${value} not found in enum`);
        }
        return new ZodEnum2({
          ...def,
          checks: [],
          ...util_exports.normalizeParams(params),
          entries: newEntries
        });
      };
    });
    ZodLiteral2 = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
      $ZodLiteral.init(inst, def);
      ZodType2.init(inst, def);
      inst.values = new Set(def.values);
      Object.defineProperty(inst, "value", {
        get() {
          if (def.values.length > 1) {
            throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
          }
          return def.values[0];
        }
      });
    });
    ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
      $ZodTransform.init(inst, def);
      ZodType2.init(inst, def);
      inst._zod.parse = (payload, _ctx) => {
        payload.addIssue = (issue2) => {
          if (typeof issue2 === "string") {
            payload.issues.push(util_exports.issue(issue2, payload.value, def));
          } else {
            const _issue = issue2;
            if (_issue.fatal)
              _issue.continue = false;
            _issue.code ?? (_issue.code = "custom");
            _issue.input ?? (_issue.input = payload.value);
            _issue.inst ?? (_issue.inst = inst);
            _issue.continue ?? (_issue.continue = true);
            payload.issues.push(util_exports.issue(_issue));
          }
        };
        const output = def.transform(payload.value, payload);
        if (output instanceof Promise) {
          return output.then((output2) => {
            payload.value = output2;
            return payload;
          });
        }
        payload.value = output;
        return payload;
      };
    });
    ZodOptional2 = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
      $ZodOptional.init(inst, def);
      ZodType2.init(inst, def);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodNullable2 = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
      $ZodNullable.init(inst, def);
      ZodType2.init(inst, def);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodDefault2 = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
      $ZodDefault.init(inst, def);
      ZodType2.init(inst, def);
      inst.unwrap = () => inst._zod.def.innerType;
      inst.removeDefault = inst.unwrap;
    });
    ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
      $ZodPrefault.init(inst, def);
      ZodType2.init(inst, def);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
      $ZodNonOptional.init(inst, def);
      ZodType2.init(inst, def);
      inst.unwrap = () => inst._zod.def.innerType;
    });
    ZodCatch2 = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
      $ZodCatch.init(inst, def);
      ZodType2.init(inst, def);
      inst.unwrap = () => inst._zod.def.innerType;
      inst.removeCatch = inst.unwrap;
    });
    ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
      $ZodPipe.init(inst, def);
      ZodType2.init(inst, def);
      inst.in = def.in;
      inst.out = def.out;
    });
    ZodReadonly2 = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
      $ZodReadonly.init(inst, def);
      ZodType2.init(inst, def);
    });
    ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
      $ZodCustom.init(inst, def);
      ZodType2.init(inst, def);
    });
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/compat.js
var init_compat = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/compat.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/coerce.js
var init_coerce = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/coerce.js"() {
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/external.js
var init_external2 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/external.js"() {
    init_core2();
    init_schemas2();
    init_checks2();
    init_errors3();
    init_parse2();
    init_compat();
    init_core2();
    init_en2();
    init_core2();
    init_locales();
    init_iso();
    init_coerce();
    config(en_default2());
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/index.js
var init_classic = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/classic/index.js"() {
    init_external2();
  }
});

// node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/index.js
var init_v4 = __esm({
  "node_modules/.pnpm/zod@3.25.76/node_modules/zod/v4/index.js"() {
    init_classic();
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/schema-deserialize.js
function parseNested(schema, value, context) {
  const result = schema["~standard"].validate(value);
  if (result instanceof Promise) {
    result.catch(() => {
    });
    return schema.parse(value);
  }
  if (!result.issues)
    return result.value;
  for (const issue2 of result.issues) {
    context.addIssue({ ...issue2, input: value });
  }
  return NEVER2;
}
function defaultOnError(schema, fallback) {
  return schema.catch(fallback);
}
function requiredDefaultOnError(schema, fallback) {
  const schemaWithCatch = schema.catch(fallback);
  return unknown().transform((value, context) => {
    if (value !== void 0)
      return schemaWithCatch.parse(value);
    context.addIssue({
      code: "custom",
      message: "Required value is missing"
    });
    return NEVER2;
  });
}
function stringTag(value, key) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return void 0;
  }
  const tag = value[key];
  return typeof tag === "string" ? tag : void 0;
}
function excludeKnownTags(schema, key, knownTags) {
  return schema.superRefine((value, context) => {
    const tag = stringTag(value, key);
    if (tag !== void 0 && knownTags.includes(tag)) {
      context.addIssue({
        code: "custom",
        path: [key],
        message: `${key} ${JSON.stringify(tag)} is reserved by a known variant, but the value does not match that variant's schema`
      });
    }
  });
}
function literalTag(option, key) {
  if (option instanceof ZodIntersection2) {
    return literalTag(option.def.left, key) ?? literalTag(option.def.right, key);
  }
  if (option instanceof ZodObject2) {
    const field = option.shape[key];
    if (field instanceof ZodLiteral2)
      return field.value;
  }
  return void 0;
}
function selectOptionsByTag(schema, key) {
  if (!(schema instanceof ZodUnion2))
    return () => schema;
  const { options } = schema;
  const tags = options.map((option) => literalTag(option, key));
  const optionsFor = (tag) => union(options.filter((_, index) => tags[index] === void 0 || tags[index] === tag));
  const byTag = /* @__PURE__ */ new Map();
  for (const tag of tags) {
    if (tag !== void 0)
      byTag.set(tag, optionsFor(tag));
  }
  const untagged = optionsFor(void 0);
  return (tag) => tag === void 0 ? schema : byTag.get(tag) ?? untagged;
}
function preserveCustomPayload(schema, key, knownTags) {
  const selectOptions = selectOptionsByTag(schema, key);
  return unknown().transform((value, context) => {
    const tag = stringTag(value, key);
    const parsed = parseNested(selectOptions(tag), value, context);
    if (parsed === NEVER2)
      return NEVER2;
    const output = parsed;
    if (tag !== void 0 && !knownTags.includes(tag)) {
      const raw = value;
      for (const [property, rawValue] of Object.entries(raw)) {
        if (property === "__proto__")
          continue;
        if (!Object.hasOwn(output, property))
          output[property] = rawValue;
      }
    }
    return output;
  });
}
function defaultOnErrorOptionalStringTag(schema, key) {
  return preprocess((value) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return value;
    }
    const record2 = value;
    const tag = record2[key];
    if (tag === void 0 || tag === null || typeof tag === "string") {
      return value;
    }
    const normalized = { ...record2 };
    delete normalized[key];
    return normalized;
  }, schema);
}
function vecSkipError(itemSchema) {
  return array(itemSchema.catch(skippedItem)).transform((items) => items.filter((item) => item !== skippedItem));
}
function defaultOnNull(schema, empty) {
  return preprocess((value) => value === null ? empty() : value, schema);
}
function wideInt() {
  return number2().refine(Number.isInteger, {
    error: "Invalid input: expected int, received number"
  });
}
function untaggedFallback(schema, key, rule) {
  return unknown().transform((value, context) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const tag = value[key];
      const rejected = "reserved" in rule ? typeof tag === "string" && rule.reserved.includes(tag) : tag !== void 0 && !(typeof tag === "string" && rule.allowed.includes(tag));
      if (rejected) {
        context.addIssue({
          code: "custom",
          path: [key],
          message: "reserved" in rule ? `${key} ${JSON.stringify(tag)} is reserved by another variant, but the value does not match that variant's schema` : `${key} ${JSON.stringify(tag)} does not select this variant: omit it or use one of ${JSON.stringify(rule.allowed)}`
        });
        return NEVER2;
      }
    }
    return parseNested(schema, value, context);
  });
}
function requireCompanionKey(schema, key, companion) {
  return schema.superRefine((value, context) => {
    if (stringTag(value, key) === void 0)
      return;
    if (stringTag(value, companion) !== void 0)
      return;
    context.addIssue({
      code: "custom",
      path: [companion],
      message: `\`${companion}\` is required when \`${key}\` is present`
    });
  });
}
var skippedItem;
var init_schema_deserialize = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/schema-deserialize.js"() {
    init_v4();
    skippedItem = /* @__PURE__ */ Symbol("skippedItem");
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/schema/zod.gen.js
var zRequestId, zSessionId, zWriteTextFileRequest, zReadTextFileRequest, zToolCallId, zToolKind, zToolCallStatus, zRole, zAnnotations, zTextContent, zImageContent, zAudioContent, zResourceLink, zTextResourceContents, zBlobResourceContents, zEmbeddedResourceResource, zEmbeddedResource, zContentBlock, zContent, zDiff, zTerminalId, zTerminal, zSessionReference, zToolCallContent, zToolCallLocation, zToolCallUpdate, zPermissionOptionId, zPermissionOptionKind, zPermissionOption, zRequestPermissionRequest, zEnvVariable, zCreateTerminalRequest, zTerminalOutputRequest, zReleaseTerminalRequest, zWaitForTerminalExitRequest, zKillTerminalRequest, zElicitationSessionScope, zElicitationRequestScope, zElicitationSchemaType, zStringFormat, zEnumOption, zStringPropertySchema, zNumberPropertySchema, zIntegerPropertySchema, zBooleanPropertySchema, zStringMultiSelectItems, zTitledMultiSelectItems, zMultiSelectItems, zMultiSelectPropertySchema, zElicitationPropertySchema, zElicitationSchema, zElicitationFormMode, zElicitationId, zElicitationUrlMode, zCreateElicitationRequest, zMcpServerAcpId, zMcpRequestId, zMessageMcpRequest, zExtRequest, zAgentRequest, zProtocolVersion, zPromptCapabilities, zMcpCapabilities, zSessionListCapabilities, zSessionDeleteCapabilities, zSessionAdditionalDirectoriesCapabilities, zSessionSystemPromptOverrideCapabilities, zSessionSystemPromptModeCapabilities, zSessionSystemPromptCapabilities, zSessionForkCapabilities, zSessionArchiveCapabilities, zSessionStatusCapabilities, zSessionOptionsCapabilities, zSessionTitleCapabilities, zSessionResumeCapabilities, zSessionCloseCapabilities, zSessionCapabilities, zAuthStatusCapabilities, zLogoutCapabilities, zAgentAuthCapabilities, zProvidersCapabilities, zQuotaCapabilities, zAgentCapabilities, zAuthMethodId, zAuthMethodTerminal, zAuthMethodAgent, zAuthMethod, zImplementation, zInitializeResponse, zAuthenticateResponse, zProviderId, zLlmProtocol, zProviderCurrentConfig, zProviderInfo, zListProvidersResponse, zSetProviderResponse, zDisableProviderResponse, zLogoutResponse, zAuthState, zAuthAccount, zAuthStatusResponse, zQuotaPoolId, zQuotaPoolState, zQuotaMeterId, zQuotaMeterStatus, zQuotaMeter, zQuotaPool, zQuotaStatusResponse, zSessionModeId, zSessionMode, zSessionModeState, zSessionConfigId, zSessionConfigOptionCategory, zSessionConfigValueId, zSessionConfigSelectOption, zSessionConfigGroupId, zSessionConfigSelectGroup, zSessionConfigSelectOptions, zSessionConfigSelect, zSessionConfigBoolean, zSessionConfigOption, zNewSessionResponse, zLoadSessionResponse, zSessionInfo, zListSessionsResponse, zDeleteSessionResponse, zForkSessionResponse, zArchiveSessionResponse, zUnarchiveSessionResponse, zSessionStatus, zSessionStatusResponse, zSessionOptionsResponse, zSetSessionTitleResponse, zResumeSessionResponse, zCloseSessionResponse, zSetSessionModeResponse, zSetSessionConfigOptionResponse, zStopReason, zUsage, zPromptResponse, zExtResponse, zErrorCode, zError, zAgentResponse, zMessageId, zContentChunk, zToolCall, zPlanEntryPriority, zPlanEntryStatus, zPlanEntry, zPlan, zPlanId, zPlanItems, zPlanMarkdown, zPlanUpdateContent, zPlanUpdate, zPlanRemoved, zUnstructuredCommandInput, zAvailableCommandInput, zAvailableCommand, zAvailableCommandsUpdate, zCurrentModeUpdate, zConfigOptionUpdate, zSessionInfoUpdate, zCost, zUsageUpdate, zNoticeSeverity, zNotice, zCompactionId, zCompactionStatus, zCompactionUpdate, zCompactionSummaryChunk, zPromptSuggestion, zPromptSuggestionsUpdate, zCursorId, zCursorForkCapabilities, zCursorCapabilities, zCursorAnchorPosition, zCursorMessageAnchor, zCursorToolCallAnchor, zCursorCompactionAnchor, zCursorAnchor, zCursorUpdate, zSessionCancelCapabilities, zSubagentSessionCapabilities, zRunningStateUpdate, zErrorStopReason, zIdleStateUpdate, zRequiresActionStateUpdate, zUnknownStateUpdate, zStateUpdate, zSubagentUpdate, zSessionMessage, zSessionMessageChunk, zSessionUpdate, zSessionNotification, zCompleteElicitationNotification, zAuthStatusUpdateNotification, zQuotaStatusUpdateNotification, zExtNotification, zAgentNotification, zFileSystemCapabilities, zCompactionCapabilities, zBooleanConfigOptionCapabilities, zSessionConfigOptionsCapabilities, zNoticeCapabilities, zPromptSuggestionsImageCapabilities, zPromptSuggestionsAudioCapabilities, zPromptSuggestionsEmbeddedContextCapabilities, zPromptSuggestionsCapabilities, zSessionCursorsCapabilities, zClientSessionCapabilities, zSubagentCapabilities, zPlanCapabilities, zAuthCapabilities, zElicitationFormCapabilities, zElicitationUrlCapabilities, zElicitationCapabilities, zClientCapabilities, zInitializeRequest, zAuthenticateRequest, zListProvidersRequest, zSetProviderRequest, zDisableProviderRequest, zLogoutRequest, zAuthStatusRequest, zQuotaStatusRequest, zHttpHeader, zMcpServerHttp, zMcpServerSse, zMcpServerAcp, zMcpServerStdio, zMcpServer, zSystemPromptMode, zSystemPrompt, zInitialSessionConfigOption, zNewSessionRequest, zLoadSessionRequest, zSessionArchiveFilter, zListSessionsRequest, zDeleteSessionRequest, zForkSessionRequest, zArchiveSessionRequest, zUnarchiveSessionRequest, zSessionStatusRequest, zSessionOptionsRequest, zSetSessionTitleRequest, zResumeSessionRequest, zCloseSessionRequest, zSetSessionModeRequest, zSetSessionConfigOptionRequest, zPromptRequest, zClientRequest, zWriteTextFileResponse, zReadTextFileResponse, zSelectedPermissionOutcome, zRequestPermissionOutcome, zRequestPermissionResponse, zCreateTerminalResponse, zTerminalExitStatus, zTerminalOutputResponse, zReleaseTerminalResponse, zWaitForTerminalExitResponse, zKillTerminalResponse, zElicitationContentValue, zElicitationAcceptAction, zCreateElicitationResponse, zMcpError, zMessageMcpResponse, zClientResponse, zCancelNotification, zMessageMcpNotification, zClientNotification, zCancelRequestNotification, zInitializeProxyRequest, zProxySuccessorRequest, zProxyRequest, zInitializeProxyResponse, zProxySuccessorResponse, zProxyResponse, zProxySuccessorNotification, zProxyNotification;
var init_zod_gen = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/schema/zod.gen.js"() {
    init_schema_deserialize();
    init_v4();
    zRequestId = union([wideInt(), string2()]).nullable();
    zSessionId = string2();
    zWriteTextFileRequest = object({
      sessionId: zSessionId,
      path: string2(),
      content: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zReadTextFileRequest = object({
      sessionId: zSessionId,
      path: string2(),
      line: int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(),
      limit: int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zToolCallId = string2();
    zToolKind = union([
      literal("read"),
      literal("edit"),
      literal("delete"),
      literal("move"),
      literal("search"),
      literal("execute"),
      literal("think"),
      literal("fetch"),
      literal("switch_mode"),
      literal("other")
    ]);
    zToolCallStatus = union([
      literal("pending"),
      literal("in_progress"),
      literal("completed"),
      literal("failed")
    ]);
    zRole = union([literal("assistant"), literal("user")]);
    zAnnotations = object({
      audience: defaultOnError(vecSkipError(zRole).nullish(), () => void 0),
      lastModified: defaultOnError(string2().nullish(), () => void 0),
      priority: defaultOnError(number2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTextContent = object({
      annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
      text: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zImageContent = object({
      annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
      data: string2(),
      mimeType: string2(),
      uri: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAudioContent = object({
      annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
      data: string2(),
      mimeType: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zResourceLink = object({
      annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      mimeType: defaultOnError(string2().nullish(), () => void 0),
      name: string2(),
      size: defaultOnError(wideInt().nullish(), () => void 0),
      title: defaultOnError(string2().nullish(), () => void 0),
      uri: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTextResourceContents = object({
      mimeType: defaultOnError(string2().nullish(), () => void 0),
      text: string2(),
      uri: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zBlobResourceContents = object({
      blob: string2(),
      mimeType: defaultOnError(string2().nullish(), () => void 0),
      uri: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zEmbeddedResourceResource = union([
      zTextResourceContents,
      zBlobResourceContents
    ]);
    zEmbeddedResource = object({
      annotations: defaultOnError(zAnnotations.nullish(), () => void 0),
      resource: zEmbeddedResourceResource,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zContentBlock = union([
      zTextContent.and(object({
        type: literal("text")
      })),
      zImageContent.and(object({
        type: literal("image")
      })),
      zAudioContent.and(object({
        type: literal("audio")
      })),
      zResourceLink.and(object({
        type: literal("resource_link")
      })),
      zEmbeddedResource.and(object({
        type: literal("resource")
      }))
    ]);
    zContent = object({
      content: zContentBlock,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zDiff = object({
      path: string2(),
      oldText: defaultOnError(string2().nullish(), () => void 0),
      newText: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTerminalId = string2();
    zTerminal = object({
      terminalId: zTerminalId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionReference = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zToolCallContent = union([
      zContent.and(object({
        type: literal("content")
      })),
      zDiff.and(object({
        type: literal("diff")
      })),
      zTerminal.and(object({
        type: literal("terminal")
      })),
      zSessionReference.and(object({
        type: literal("session")
      }))
    ]);
    zToolCallLocation = object({
      path: string2(),
      line: defaultOnError(int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zToolCallUpdate = object({
      toolCallId: zToolCallId,
      kind: defaultOnError(zToolKind.nullish(), () => void 0),
      status: defaultOnError(zToolCallStatus.nullish(), () => void 0),
      title: defaultOnError(string2().nullish(), () => void 0),
      name: defaultOnError(string2().nullish(), () => void 0),
      content: defaultOnError(vecSkipError(zToolCallContent).nullish(), () => void 0),
      locations: defaultOnError(vecSkipError(zToolCallLocation).nullish(), () => void 0),
      rawInput: defaultOnError(unknown().optional(), () => void 0),
      rawOutput: defaultOnError(unknown().optional(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPermissionOptionId = string2();
    zPermissionOptionKind = union([
      literal("allow_once"),
      literal("allow_always"),
      literal("reject_once"),
      literal("reject_always")
    ]);
    zPermissionOption = object({
      optionId: zPermissionOptionId,
      name: string2(),
      kind: zPermissionOptionKind,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zRequestPermissionRequest = object({
      sessionId: zSessionId,
      toolCall: zToolCallUpdate,
      options: array(zPermissionOption),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zEnvVariable = object({
      name: string2(),
      value: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCreateTerminalRequest = object({
      sessionId: zSessionId,
      command: string2(),
      args: defaultOnNull(array(string2()), () => []).optional(),
      env: defaultOnNull(array(zEnvVariable), () => []).optional(),
      cwd: string2().nullish(),
      outputByteLimit: wideInt().gte(0).nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTerminalOutputRequest = object({
      sessionId: zSessionId,
      terminalId: zTerminalId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zReleaseTerminalRequest = object({
      sessionId: zSessionId,
      terminalId: zTerminalId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zWaitForTerminalExitRequest = object({
      sessionId: zSessionId,
      terminalId: zTerminalId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zKillTerminalRequest = object({
      sessionId: zSessionId,
      terminalId: zTerminalId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationSessionScope = object({
      sessionId: zSessionId,
      toolCallId: defaultOnError(zToolCallId.nullish(), () => void 0)
    });
    zElicitationRequestScope = object({
      requestId: zRequestId
    });
    zElicitationSchemaType = literal("object");
    zStringFormat = union([
      literal("email"),
      literal("uri"),
      literal("date"),
      literal("date-time")
    ]);
    zEnumOption = object({
      const: string2(),
      title: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zStringPropertySchema = object({
      title: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      minLength: int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(),
      maxLength: int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(),
      pattern: string2().nullish(),
      format: zStringFormat.nullish(),
      default: defaultOnError(string2().nullish(), () => void 0),
      enum: array(string2()).nullish(),
      oneOf: array(zEnumOption).nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zNumberPropertySchema = object({
      title: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      minimum: number2().nullish(),
      maximum: number2().nullish(),
      default: defaultOnError(number2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zIntegerPropertySchema = object({
      title: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      minimum: wideInt().nullish(),
      maximum: wideInt().nullish(),
      default: defaultOnError(wideInt().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zBooleanPropertySchema = object({
      title: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      default: defaultOnError(boolean2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zStringMultiSelectItems = object({
      enum: array(string2()),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTitledMultiSelectItems = object({
      anyOf: array(zEnumOption),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMultiSelectItems = preserveCustomPayload(union([
      zStringMultiSelectItems.and(object({
        type: literal("string")
      })),
      excludeKnownTags(object({
        type: string2()
      }), "type", ["string"]),
      zTitledMultiSelectItems
    ]), "type", ["string"]);
    zMultiSelectPropertySchema = object({
      title: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      minItems: wideInt().gte(0).nullish(),
      maxItems: wideInt().gte(0).nullish(),
      items: zMultiSelectItems,
      default: defaultOnError(vecSkipError(string2()).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationPropertySchema = preserveCustomPayload(union([
      zStringPropertySchema.and(object({
        type: literal("string")
      })),
      zNumberPropertySchema.and(object({
        type: literal("number")
      })),
      zIntegerPropertySchema.and(object({
        type: literal("integer")
      })),
      zBooleanPropertySchema.and(object({
        type: literal("boolean")
      })),
      zMultiSelectPropertySchema.and(object({
        type: literal("array")
      })),
      excludeKnownTags(object({
        type: string2()
      }), "type", ["array", "boolean", "integer", "number", "string"])
    ]), "type", ["array", "boolean", "integer", "number", "string"]);
    zElicitationSchema = object({
      type: defaultOnError(zElicitationSchemaType.optional().default("object"), () => "object"),
      title: defaultOnError(string2().nullish(), () => void 0),
      properties: record(string2(), zElicitationPropertySchema).optional().default({}),
      required: array(string2()).nullish(),
      description: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationFormMode = intersection(union([zElicitationSessionScope, zElicitationRequestScope]), object({
      requestedSchema: zElicitationSchema
    }));
    zElicitationId = string2();
    zElicitationUrlMode = intersection(union([zElicitationSessionScope, zElicitationRequestScope]), object({
      elicitationId: zElicitationId,
      url: url()
    }));
    zCreateElicitationRequest = preserveCustomPayload(intersection(union([
      zElicitationFormMode.and(object({
        mode: literal("form")
      })),
      zElicitationUrlMode.and(object({
        mode: literal("url")
      })),
      excludeKnownTags(intersection(union([zElicitationSessionScope, zElicitationRequestScope]), object({
        mode: string2()
      })), "mode", ["form", "url"])
    ]), object({
      message: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    })), "mode", ["form", "url"]);
    zMcpServerAcpId = string2();
    zMcpRequestId = string2();
    zMessageMcpRequest = requireCompanionKey(object({
      serverId: zMcpServerAcpId,
      requestId: zMcpRequestId,
      method: string2(),
      params: record(string2(), unknown()).nullish(),
      sessionId: zSessionId.nullish(),
      toolCallId: defaultOnError(zToolCallId.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    }), "toolCallId", "sessionId");
    zExtRequest = unknown();
    zAgentRequest = object({
      id: zRequestId,
      method: string2(),
      params: union([
        zWriteTextFileRequest,
        zReadTextFileRequest,
        zRequestPermissionRequest,
        zCreateTerminalRequest,
        zTerminalOutputRequest,
        zReleaseTerminalRequest,
        zWaitForTerminalExitRequest,
        zKillTerminalRequest,
        zCreateElicitationRequest,
        zMessageMcpRequest,
        zExtRequest
      ]).nullish()
    });
    zProtocolVersion = int().gte(0).lte(65535);
    zPromptCapabilities = object({
      image: defaultOnError(boolean2().optional().default(false), () => false),
      audio: defaultOnError(boolean2().optional().default(false), () => false),
      embeddedContext: defaultOnError(boolean2().optional().default(false), () => false),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMcpCapabilities = object({
      http: defaultOnError(boolean2().optional().default(false), () => false),
      sse: defaultOnError(boolean2().optional().default(false), () => false),
      acp: defaultOnError(boolean2().optional().default(false), () => false),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionListCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionDeleteCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionAdditionalDirectoriesCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionSystemPromptOverrideCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionSystemPromptModeCapabilities = object({
      override: defaultOnError(zSessionSystemPromptOverrideCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionSystemPromptCapabilities = object({
      mode: defaultOnError(zSessionSystemPromptModeCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionForkCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionArchiveCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionStatusCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionOptionsCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionTitleCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionResumeCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionCloseCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionCapabilities = object({
      list: defaultOnError(zSessionListCapabilities.nullish(), () => void 0),
      delete: defaultOnError(zSessionDeleteCapabilities.nullish(), () => void 0),
      additionalDirectories: defaultOnError(zSessionAdditionalDirectoriesCapabilities.nullish(), () => void 0),
      systemPrompt: defaultOnError(zSessionSystemPromptCapabilities.nullish(), () => void 0),
      fork: defaultOnError(zSessionForkCapabilities.nullish(), () => void 0),
      archive: defaultOnError(zSessionArchiveCapabilities.nullish(), () => void 0),
      status: defaultOnError(zSessionStatusCapabilities.nullish(), () => void 0),
      options: defaultOnError(zSessionOptionsCapabilities.nullish(), () => void 0),
      title: defaultOnError(zSessionTitleCapabilities.nullish(), () => void 0),
      resume: defaultOnError(zSessionResumeCapabilities.nullish(), () => void 0),
      close: defaultOnError(zSessionCloseCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthStatusCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zLogoutCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAgentAuthCapabilities = object({
      status: defaultOnError(zAuthStatusCapabilities.nullish(), () => void 0),
      logout: defaultOnError(zLogoutCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zProvidersCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zQuotaCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAgentCapabilities = object({
      loadSession: defaultOnError(boolean2().optional().default(false), () => false),
      promptCapabilities: defaultOnError(zPromptCapabilities.optional().default({
        image: false,
        audio: false,
        embeddedContext: false
      }), () => ({
        image: false,
        audio: false,
        embeddedContext: false
      })),
      mcpCapabilities: defaultOnError(zMcpCapabilities.optional().default({
        http: false,
        sse: false,
        acp: false
      }), () => ({
        http: false,
        sse: false,
        acp: false
      })),
      sessionCapabilities: defaultOnError(zSessionCapabilities.optional().default({}), () => ({})),
      auth: defaultOnError(zAgentAuthCapabilities.optional().default({}), () => ({})),
      providers: defaultOnError(zProvidersCapabilities.nullish(), () => void 0),
      quota: defaultOnError(zQuotaCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthMethodId = string2();
    zAuthMethodTerminal = object({
      id: zAuthMethodId,
      name: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      args: defaultOnNull(array(string2()), () => []).optional(),
      env: defaultOnNull(record(string2(), string2()), () => ({})).optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthMethodAgent = object({
      id: zAuthMethodId,
      name: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthMethod = union([
      zAuthMethodTerminal.and(object({
        type: literal("terminal")
      })),
      zAuthMethodAgent
    ]);
    zImplementation = object({
      name: string2(),
      title: defaultOnError(string2().nullish(), () => void 0),
      version: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zInitializeResponse = object({
      protocolVersion: zProtocolVersion,
      agentCapabilities: defaultOnError(zAgentCapabilities.optional().default({
        loadSession: false,
        promptCapabilities: {
          image: false,
          audio: false,
          embeddedContext: false
        },
        mcpCapabilities: {
          http: false,
          sse: false,
          acp: false
        },
        sessionCapabilities: {},
        auth: {}
      }), () => ({
        loadSession: false,
        promptCapabilities: {
          image: false,
          audio: false,
          embeddedContext: false
        },
        mcpCapabilities: {
          http: false,
          sse: false,
          acp: false
        },
        sessionCapabilities: {},
        auth: {}
      })),
      authMethods: defaultOnError(vecSkipError(zAuthMethod).optional().default([]), () => []),
      agentInfo: defaultOnError(zImplementation.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthenticateResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zProviderId = string2();
    zLlmProtocol = union([
      literal("anthropic"),
      literal("openai"),
      literal("azure"),
      literal("vertex"),
      literal("bedrock"),
      string2()
    ]);
    zProviderCurrentConfig = object({
      apiType: zLlmProtocol,
      baseUrl: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zProviderInfo = object({
      providerId: zProviderId,
      supported: requiredDefaultOnError(vecSkipError(zLlmProtocol), () => []),
      required: boolean2(),
      current: zProviderCurrentConfig.nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zListProvidersResponse = object({
      providers: array(zProviderInfo),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetProviderResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zDisableProviderResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zLogoutResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthState = union([
      literal("authenticated"),
      literal("unauthenticated"),
      literal("not_required"),
      literal("unknown"),
      string2()
    ]);
    zAuthAccount = object({
      label: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      active: defaultOnError(boolean2().nullish(), () => void 0),
      name: defaultOnError(string2().nullish(), () => void 0),
      email: defaultOnError(string2().nullish(), () => void 0),
      organization: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthStatusResponse = object({
      state: zAuthState,
      accounts: defaultOnError(vecSkipError(zAuthAccount).optional(), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zQuotaPoolId = string2();
    zQuotaPoolState = union([
      literal("available"),
      literal("exhausted"),
      literal("unavailable"),
      string2()
    ]);
    zQuotaMeterId = string2();
    zQuotaMeterStatus = union([
      literal("ok"),
      literal("warning"),
      literal("exceeded"),
      string2()
    ]);
    zQuotaMeter = object({
      meterId: zQuotaMeterId,
      label: defaultOnError(string2().nullish(), () => void 0),
      usedPercent: defaultOnError(number2().nullish(), () => void 0),
      used: defaultOnError(number2().nullish(), () => void 0),
      limit: defaultOnError(number2().nullish(), () => void 0),
      remaining: defaultOnError(number2().nullish(), () => void 0),
      unit: defaultOnError(string2().nullish(), () => void 0),
      window: defaultOnError(string2().nullish(), () => void 0),
      resetsAt: defaultOnError(iso_exports.datetime({ offset: true }).nullish(), () => void 0),
      status: defaultOnError(zQuotaMeterStatus.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zQuotaPool = object({
      poolId: zQuotaPoolId,
      label: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      state: defaultOnError(zQuotaPoolState.nullish(), () => void 0),
      meters: requiredDefaultOnError(vecSkipError(zQuotaMeter), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zQuotaStatusResponse = object({
      pools: requiredDefaultOnError(vecSkipError(zQuotaPool), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionModeId = string2();
    zSessionMode = object({
      id: zSessionModeId,
      name: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionModeState = object({
      currentModeId: zSessionModeId,
      availableModes: requiredDefaultOnError(vecSkipError(zSessionMode), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionConfigId = string2();
    zSessionConfigOptionCategory = union([
      literal("mode"),
      literal("model"),
      literal("model_config"),
      literal("speed"),
      literal("thought_level"),
      string2()
    ]);
    zSessionConfigValueId = string2();
    zSessionConfigSelectOption = object({
      value: zSessionConfigValueId,
      name: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionConfigGroupId = string2();
    zSessionConfigSelectGroup = object({
      group: zSessionConfigGroupId,
      name: string2(),
      options: requiredDefaultOnError(vecSkipError(zSessionConfigSelectOption), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionConfigSelectOptions = union([
      array(zSessionConfigSelectOption),
      array(zSessionConfigSelectGroup)
    ]);
    zSessionConfigSelect = object({
      currentValue: zSessionConfigValueId,
      options: zSessionConfigSelectOptions
    });
    zSessionConfigBoolean = object({
      currentValue: boolean2()
    });
    zSessionConfigOption = intersection(union([
      zSessionConfigSelect.and(object({
        type: literal("select")
      })),
      zSessionConfigBoolean.and(object({
        type: literal("boolean")
      }))
    ]), object({
      id: zSessionConfigId,
      name: string2(),
      description: defaultOnError(string2().nullish(), () => void 0),
      category: defaultOnError(zSessionConfigOptionCategory.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    }));
    zNewSessionResponse = object({
      sessionId: zSessionId,
      modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
      configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zLoadSessionResponse = object({
      modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
      configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionInfo = object({
      sessionId: zSessionId,
      cwd: string2(),
      additionalDirectories: defaultOnError(vecSkipError(string2()).optional(), () => []),
      title: defaultOnError(string2().nullish(), () => void 0),
      updatedAt: defaultOnError(string2().nullish(), () => void 0),
      archived: defaultOnError(boolean2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zListSessionsResponse = object({
      sessions: requiredDefaultOnError(vecSkipError(zSessionInfo), () => []),
      nextCursor: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zDeleteSessionResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zForkSessionResponse = object({
      sessionId: zSessionId,
      modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
      configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zArchiveSessionResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zUnarchiveSessionResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionStatus = union([
      literal("open"),
      literal("saved"),
      string2()
    ]);
    zSessionStatusResponse = object({
      status: zSessionStatus,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionOptionsResponse = object({
      modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
      configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetSessionTitleResponse = object({
      title: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zResumeSessionResponse = object({
      modes: defaultOnError(zSessionModeState.nullish(), () => void 0),
      configOptions: defaultOnError(vecSkipError(zSessionConfigOption).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCloseSessionResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetSessionModeResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetSessionConfigOptionResponse = object({
      configOptions: requiredDefaultOnError(vecSkipError(zSessionConfigOption), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zStopReason = union([
      literal("end_turn"),
      literal("max_tokens"),
      literal("max_turn_requests"),
      literal("refusal"),
      literal("cancelled")
    ]);
    zUsage = object({
      totalTokens: wideInt().gte(0),
      inputTokens: wideInt().gte(0),
      outputTokens: wideInt().gte(0),
      thoughtTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
      cachedReadTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
      cachedWriteTokens: defaultOnError(wideInt().gte(0).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPromptResponse = object({
      stopReason: zStopReason,
      usage: defaultOnError(zUsage.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zExtResponse = unknown();
    zErrorCode = union([
      literal(-32700),
      literal(-32600),
      literal(-32601),
      literal(-32602),
      literal(-32603),
      literal(-32800),
      literal(-32e3),
      literal(-32002),
      literal(-32003),
      int().min(-2147483648, {
        error: "Invalid value: Expected int32 to be >= -2147483648"
      }).max(2147483647, {
        error: "Invalid value: Expected int32 to be <= 2147483647"
      })
    ]);
    zError = object({
      code: zErrorCode,
      message: string2(),
      data: defaultOnError(unknown().optional(), () => void 0)
    });
    zAgentResponse = union([
      object({
        id: zRequestId,
        result: union([
          zInitializeResponse,
          zAuthenticateResponse,
          zListProvidersResponse,
          zSetProviderResponse,
          zDisableProviderResponse,
          zLogoutResponse,
          zAuthStatusResponse,
          zQuotaStatusResponse,
          zNewSessionResponse,
          zLoadSessionResponse,
          zListSessionsResponse,
          zDeleteSessionResponse,
          zForkSessionResponse,
          zArchiveSessionResponse,
          zUnarchiveSessionResponse,
          zSessionStatusResponse,
          zSessionOptionsResponse,
          zSetSessionTitleResponse,
          zResumeSessionResponse,
          zCloseSessionResponse,
          zSetSessionModeResponse,
          zSetSessionConfigOptionResponse,
          zPromptResponse,
          zExtResponse
        ])
      }),
      object({
        id: zRequestId,
        error: zError
      })
    ]);
    zMessageId = string2();
    zContentChunk = object({
      content: zContentBlock,
      messageId: defaultOnError(zMessageId.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zToolCall = object({
      toolCallId: zToolCallId,
      title: string2(),
      name: defaultOnError(string2().nullish(), () => void 0),
      kind: defaultOnError(zToolKind.optional(), () => void 0),
      status: defaultOnError(zToolCallStatus.optional(), () => void 0),
      content: defaultOnError(vecSkipError(zToolCallContent).optional(), () => []),
      locations: defaultOnError(vecSkipError(zToolCallLocation).optional(), () => []),
      rawInput: defaultOnError(unknown().optional(), () => void 0),
      rawOutput: defaultOnError(unknown().optional(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlanEntryPriority = union([
      literal("high"),
      literal("medium"),
      literal("low")
    ]);
    zPlanEntryStatus = union([
      literal("pending"),
      literal("in_progress"),
      literal("completed")
    ]);
    zPlanEntry = object({
      content: string2(),
      priority: zPlanEntryPriority,
      status: zPlanEntryStatus,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlan = object({
      entries: requiredDefaultOnError(vecSkipError(zPlanEntry), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlanId = string2();
    zPlanItems = object({
      planId: zPlanId,
      entries: requiredDefaultOnError(vecSkipError(zPlanEntry), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlanMarkdown = object({
      planId: zPlanId,
      content: string2(),
      path: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlanUpdateContent = union([
      zPlanItems.and(object({
        type: literal("items")
      })),
      zPlanMarkdown.and(object({
        type: literal("markdown")
      }))
    ]);
    zPlanUpdate = object({
      plan: zPlanUpdateContent,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlanRemoved = object({
      planId: zPlanId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zUnstructuredCommandInput = object({
      hint: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAvailableCommandInput = zUnstructuredCommandInput;
    zAvailableCommand = object({
      name: string2(),
      description: string2(),
      input: defaultOnError(zAvailableCommandInput.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAvailableCommandsUpdate = object({
      availableCommands: requiredDefaultOnError(vecSkipError(zAvailableCommand), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCurrentModeUpdate = object({
      currentModeId: zSessionModeId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zConfigOptionUpdate = object({
      configOptions: requiredDefaultOnError(vecSkipError(zSessionConfigOption), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionInfoUpdate = object({
      title: defaultOnError(string2().nullish(), () => void 0),
      updatedAt: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCost = object({
      amount: number2(),
      currency: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zUsageUpdate = object({
      used: wideInt().gte(0),
      size: wideInt().gte(0),
      cost: defaultOnError(zCost.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zNoticeSeverity = union([
      literal("info"),
      literal("warning"),
      literal("error"),
      string2()
    ]);
    zNotice = object({
      severity: zNoticeSeverity,
      title: string2().min(1),
      description: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCompactionId = string2();
    zCompactionStatus = union([
      literal("in_progress"),
      literal("completed"),
      literal("failed"),
      literal("cancelled"),
      string2()
    ]);
    zCompactionUpdate = object({
      compactionId: zCompactionId,
      status: zCompactionStatus,
      summary: defaultOnError(vecSkipError(zContentBlock).nullish(), () => void 0),
      error: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCompactionSummaryChunk = object({
      compactionId: zCompactionId,
      content: zContentBlock,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPromptSuggestion = object({
      prompt: array(zContentBlock).min(1),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPromptSuggestionsUpdate = object({
      suggestions: vecSkipError(zPromptSuggestion),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCursorId = string2();
    zCursorForkCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCursorCapabilities = object({
      fork: defaultOnError(zCursorForkCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCursorAnchorPosition = union([
      literal("before"),
      literal("after"),
      string2()
    ]);
    zCursorMessageAnchor = object({
      messageId: zMessageId,
      position: zCursorAnchorPosition,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCursorToolCallAnchor = object({
      toolCallId: zToolCallId,
      position: zCursorAnchorPosition,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCursorCompactionAnchor = object({
      compactionId: zCompactionId,
      position: zCursorAnchorPosition,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCursorAnchor = preserveCustomPayload(union([
      zCursorMessageAnchor.and(object({
        type: literal("user_message")
      })),
      zCursorMessageAnchor.and(object({
        type: literal("agent_message")
      })),
      zCursorMessageAnchor.and(object({
        type: literal("agent_thought")
      })),
      zCursorMessageAnchor.and(object({
        type: literal("session_message")
      })),
      zCursorToolCallAnchor.and(object({
        type: literal("tool_call")
      })),
      zCursorCompactionAnchor.and(object({
        type: literal("compaction")
      })),
      excludeKnownTags(object({
        type: string2()
      }), "type", [
        "agent_message",
        "agent_thought",
        "compaction",
        "session_message",
        "tool_call",
        "user_message"
      ])
    ]), "type", [
      "agent_message",
      "agent_thought",
      "compaction",
      "session_message",
      "tool_call",
      "user_message"
    ]);
    zCursorUpdate = object({
      cursorId: zCursorId,
      capabilities: defaultOnError(zCursorCapabilities.nullish(), () => void 0),
      anchor: zCursorAnchor.nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionCancelCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSubagentSessionCapabilities = object({
      cancel: defaultOnError(zSessionCancelCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zRunningStateUpdate = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zErrorStopReason = object({
      error: defaultOnError(zError.nullish(), () => void 0)
    });
    zIdleStateUpdate = defaultOnErrorOptionalStringTag(preserveCustomPayload(intersection(union([
      object({
        stopReason: literal("end_turn")
      }),
      object({
        stopReason: literal("max_tokens")
      }),
      object({
        stopReason: literal("max_turn_requests")
      }),
      object({
        stopReason: literal("refusal")
      }),
      object({
        stopReason: literal("cancelled")
      }),
      zErrorStopReason.and(object({
        stopReason: literal("error")
      })),
      excludeKnownTags(object({
        stopReason: string2()
      }), "stopReason", [
        "cancelled",
        "end_turn",
        "error",
        "max_tokens",
        "max_turn_requests",
        "refusal"
      ]),
      object({
        stopReason: _null3().optional()
      })
    ]), object({
      usage: defaultOnError(zUsage.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0),
      stopReason: defaultOnError(string2().nullish(), () => void 0)
    })), "stopReason", [
      "cancelled",
      "end_turn",
      "error",
      "max_tokens",
      "max_turn_requests",
      "refusal"
    ]), "stopReason");
    zRequiresActionStateUpdate = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zUnknownStateUpdate = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zStateUpdate = preserveCustomPayload(union([
      zRunningStateUpdate.and(object({
        state: literal("running")
      })),
      zIdleStateUpdate.and(object({
        state: literal("idle")
      })),
      zRequiresActionStateUpdate.and(object({
        state: literal("requires_action")
      })),
      zUnknownStateUpdate.and(object({
        state: literal("unknown")
      })),
      excludeKnownTags(object({
        state: string2()
      }), "state", ["idle", "requires_action", "running", "unknown"])
    ]), "state", ["idle", "requires_action", "running", "unknown"]);
    zSubagentUpdate = object({
      sessionId: zSessionId,
      title: defaultOnError(string2().nullish(), () => void 0),
      description: defaultOnError(string2().nullish(), () => void 0),
      capabilities: defaultOnError(zSubagentSessionCapabilities.nullish(), () => void 0),
      state: defaultOnError(zStateUpdate.nullish(), () => void 0),
      cwd: string2().nullish(),
      additionalDirectories: array(string2()).nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionMessage = object({
      messageId: zMessageId,
      senderSessionId: defaultOnError(zSessionId.nullish(), () => void 0),
      recipientSessionId: defaultOnError(zSessionId.nullish(), () => void 0),
      senderMessageId: defaultOnError(zMessageId.nullish(), () => void 0),
      recipientMessageId: defaultOnError(zMessageId.nullish(), () => void 0),
      content: defaultOnError(vecSkipError(zContentBlock).nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionMessageChunk = object({
      messageId: zMessageId,
      content: zContentBlock,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionUpdate = union([
      zContentChunk.and(object({
        sessionUpdate: literal("user_message_chunk")
      })),
      zContentChunk.and(object({
        sessionUpdate: literal("agent_message_chunk")
      })),
      zContentChunk.and(object({
        sessionUpdate: literal("agent_thought_chunk")
      })),
      zToolCall.and(object({
        sessionUpdate: literal("tool_call")
      })),
      zToolCallUpdate.and(object({
        sessionUpdate: literal("tool_call_update")
      })),
      zPlan.and(object({
        sessionUpdate: literal("plan")
      })),
      zPlanUpdate.and(object({
        sessionUpdate: literal("plan_update")
      })),
      zPlanRemoved.and(object({
        sessionUpdate: literal("plan_removed")
      })),
      zAvailableCommandsUpdate.and(object({
        sessionUpdate: literal("available_commands_update")
      })),
      zCurrentModeUpdate.and(object({
        sessionUpdate: literal("current_mode_update")
      })),
      zConfigOptionUpdate.and(object({
        sessionUpdate: literal("config_option_update")
      })),
      zSessionInfoUpdate.and(object({
        sessionUpdate: literal("session_info_update")
      })),
      zUsageUpdate.and(object({
        sessionUpdate: literal("usage_update")
      })),
      zNotice.and(object({
        sessionUpdate: literal("notice")
      })),
      zCompactionUpdate.and(object({
        sessionUpdate: literal("compaction_update")
      })),
      zCompactionSummaryChunk.and(object({
        sessionUpdate: literal("compaction_summary_chunk")
      })),
      zPromptSuggestionsUpdate.and(object({
        sessionUpdate: literal("prompt_suggestions_update")
      })),
      zCursorUpdate.and(object({
        sessionUpdate: literal("cursor_update")
      })),
      zSubagentUpdate.and(object({
        sessionUpdate: literal("subagent_update")
      })),
      zSessionMessage.and(object({
        sessionUpdate: literal("session_message")
      })),
      zSessionMessageChunk.and(object({
        sessionUpdate: literal("session_message_chunk")
      }))
    ]);
    zSessionNotification = object({
      sessionId: zSessionId,
      update: zSessionUpdate,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCompleteElicitationNotification = object({
      elicitationId: zElicitationId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthStatusUpdateNotification = object({
      state: zAuthState,
      accounts: defaultOnError(vecSkipError(zAuthAccount).optional(), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zQuotaStatusUpdateNotification = object({
      pools: requiredDefaultOnError(vecSkipError(zQuotaPool), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zExtNotification = unknown();
    zAgentNotification = object({
      method: string2(),
      params: union([
        zSessionNotification,
        zCompleteElicitationNotification,
        zAuthStatusUpdateNotification,
        zQuotaStatusUpdateNotification,
        zExtNotification
      ]).nullish()
    });
    zFileSystemCapabilities = object({
      readTextFile: defaultOnError(boolean2().optional().default(false), () => false),
      writeTextFile: defaultOnError(boolean2().optional().default(false), () => false),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCompactionCapabilities = record(string2(), unknown());
    zBooleanConfigOptionCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionConfigOptionsCapabilities = object({
      boolean: defaultOnError(zBooleanConfigOptionCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zNoticeCapabilities = record(string2(), unknown());
    zPromptSuggestionsImageCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPromptSuggestionsAudioCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPromptSuggestionsEmbeddedContextCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPromptSuggestionsCapabilities = object({
      image: defaultOnError(zPromptSuggestionsImageCapabilities.nullish(), () => void 0),
      audio: defaultOnError(zPromptSuggestionsAudioCapabilities.nullish(), () => void 0),
      embeddedContext: defaultOnError(zPromptSuggestionsEmbeddedContextCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionCursorsCapabilities = record(string2(), unknown());
    zClientSessionCapabilities = object({
      compaction: defaultOnError(zCompactionCapabilities.nullish(), () => void 0),
      configOptions: defaultOnError(zSessionConfigOptionsCapabilities.nullish(), () => void 0),
      notices: defaultOnError(zNoticeCapabilities.nullish(), () => void 0),
      promptSuggestions: defaultOnError(zPromptSuggestionsCapabilities.nullish(), () => void 0),
      cursors: defaultOnError(zSessionCursorsCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSubagentCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zPlanCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthCapabilities = object({
      terminal: defaultOnError(boolean2().optional().default(false), () => false),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationFormCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationUrlCapabilities = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationCapabilities = object({
      form: defaultOnError(zElicitationFormCapabilities.nullish(), () => void 0),
      url: defaultOnError(zElicitationUrlCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zClientCapabilities = object({
      fs: defaultOnError(zFileSystemCapabilities.optional().default({ readTextFile: false, writeTextFile: false }), () => ({ readTextFile: false, writeTextFile: false })),
      terminal: defaultOnError(boolean2().optional().default(false), () => false),
      session: defaultOnError(zClientSessionCapabilities.nullish(), () => void 0),
      subagents: defaultOnError(zSubagentCapabilities.nullish(), () => void 0),
      plan: defaultOnError(zPlanCapabilities.nullish(), () => void 0),
      auth: defaultOnError(zAuthCapabilities.optional().default({ terminal: false }), () => ({ terminal: false })),
      elicitation: defaultOnError(zElicitationCapabilities.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zInitializeRequest = object({
      protocolVersion: zProtocolVersion,
      clientCapabilities: defaultOnError(zClientCapabilities.optional().default({
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        auth: { terminal: false }
      }), () => ({
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        auth: { terminal: false }
      })),
      clientInfo: defaultOnError(zImplementation.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthenticateRequest = object({
      methodId: zAuthMethodId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zListProvidersRequest = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetProviderRequest = object({
      providerId: zProviderId,
      apiType: zLlmProtocol,
      baseUrl: string2(),
      headers: record(string2(), string2()).optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zDisableProviderRequest = object({
      providerId: zProviderId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zLogoutRequest = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zAuthStatusRequest = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zQuotaStatusRequest = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zHttpHeader = object({
      name: string2(),
      value: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMcpServerHttp = object({
      name: string2(),
      url: string2(),
      headers: defaultOnNull(array(zHttpHeader), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMcpServerSse = object({
      name: string2(),
      url: string2(),
      headers: defaultOnNull(array(zHttpHeader), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMcpServerAcp = object({
      name: string2(),
      serverId: zMcpServerAcpId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMcpServerStdio = object({
      name: string2(),
      command: string2(),
      args: defaultOnNull(array(string2()), () => []),
      env: defaultOnNull(array(zEnvVariable), () => []),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMcpServer = union([
      zMcpServerHttp.and(object({
        type: literal("http")
      })),
      zMcpServerSse.and(object({
        type: literal("sse")
      })),
      zMcpServerAcp.and(object({
        type: literal("acp")
      })),
      untaggedFallback(zMcpServerStdio, "type", { allowed: ["stdio"] })
    ]);
    zSystemPromptMode = union([
      literal("append"),
      literal("override"),
      string2()
    ]);
    zSystemPrompt = object({
      mode: zSystemPromptMode,
      content: array(zContentBlock),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zInitialSessionConfigOption = intersection(union([
      object({
        type: literal("boolean"),
        value: boolean2()
      }),
      untaggedFallback(object({
        value: zSessionConfigValueId
      }), "type", { reserved: ["boolean"] })
    ]), object({
      configId: zSessionConfigId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    }));
    zNewSessionRequest = object({
      cwd: string2(),
      additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
      mcpServers: defaultOnNull(array(zMcpServer), () => []),
      systemPrompt: zSystemPrompt.nullish(),
      configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zLoadSessionRequest = object({
      mcpServers: defaultOnNull(array(zMcpServer), () => []),
      cwd: string2(),
      additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
      sessionId: zSessionId,
      systemPrompt: zSystemPrompt.nullish(),
      configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionArchiveFilter = union([
      literal("exclude"),
      literal("include"),
      literal("only"),
      string2()
    ]);
    zListSessionsRequest = object({
      cwd: string2().nullish(),
      cursor: string2().nullish(),
      archived: zSessionArchiveFilter.nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zDeleteSessionRequest = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zForkSessionRequest = object({
      sessionId: zSessionId,
      cursorId: zCursorId.nullish(),
      cwd: string2(),
      additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
      mcpServers: defaultOnNull(array(zMcpServer), () => []).optional(),
      systemPrompt: zSystemPrompt.nullish(),
      configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zArchiveSessionRequest = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zUnarchiveSessionRequest = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionStatusRequest = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSessionOptionsRequest = object({
      cwd: string2(),
      additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
      sessionId: zSessionId.nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetSessionTitleRequest = object({
      sessionId: zSessionId,
      title: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zResumeSessionRequest = object({
      sessionId: zSessionId,
      cwd: string2(),
      additionalDirectories: defaultOnNull(array(string2()), () => []).optional(),
      mcpServers: defaultOnNull(array(zMcpServer), () => []).optional(),
      systemPrompt: zSystemPrompt.nullish(),
      configOptions: defaultOnNull(array(zInitialSessionConfigOption), () => []).optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCloseSessionRequest = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetSessionModeRequest = object({
      sessionId: zSessionId,
      modeId: zSessionModeId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSetSessionConfigOptionRequest = intersection(union([
      object({
        type: literal("boolean"),
        value: boolean2()
      }),
      untaggedFallback(object({
        value: zSessionConfigValueId
      }), "type", { reserved: ["boolean"] })
    ]), object({
      sessionId: zSessionId,
      configId: zSessionConfigId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    }));
    zPromptRequest = object({
      sessionId: zSessionId,
      prompt: array(zContentBlock),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zClientRequest = object({
      id: zRequestId,
      method: string2(),
      params: union([
        zInitializeRequest,
        zAuthenticateRequest,
        zListProvidersRequest,
        zSetProviderRequest,
        zDisableProviderRequest,
        zLogoutRequest,
        zAuthStatusRequest,
        zQuotaStatusRequest,
        zNewSessionRequest,
        zLoadSessionRequest,
        zListSessionsRequest,
        zDeleteSessionRequest,
        zForkSessionRequest,
        zArchiveSessionRequest,
        zUnarchiveSessionRequest,
        zSessionStatusRequest,
        zSessionOptionsRequest,
        zSetSessionTitleRequest,
        zResumeSessionRequest,
        zCloseSessionRequest,
        zSetSessionModeRequest,
        zSetSessionConfigOptionRequest,
        zPromptRequest,
        zExtRequest
      ]).nullish()
    });
    zWriteTextFileResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zReadTextFileResponse = object({
      content: string2(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zSelectedPermissionOutcome = object({
      optionId: zPermissionOptionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zRequestPermissionOutcome = union([
      object({
        outcome: literal("cancelled")
      }),
      zSelectedPermissionOutcome.and(object({
        outcome: literal("selected")
      }))
    ]);
    zRequestPermissionResponse = object({
      outcome: zRequestPermissionOutcome,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zCreateTerminalResponse = object({
      terminalId: zTerminalId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTerminalExitStatus = object({
      exitCode: defaultOnError(int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(), () => void 0),
      signal: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zTerminalOutputResponse = object({
      output: string2(),
      truncated: boolean2(),
      exitStatus: defaultOnError(zTerminalExitStatus.nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zReleaseTerminalResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zWaitForTerminalExitResponse = object({
      exitCode: defaultOnError(int().gte(0).max(4294967295, {
        error: "Invalid value: Expected uint32 to be <= 4294967295"
      }).nullish(), () => void 0),
      signal: defaultOnError(string2().nullish(), () => void 0),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zKillTerminalResponse = object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zElicitationContentValue = union([
      string2(),
      wideInt(),
      number2(),
      boolean2(),
      array(string2())
    ]);
    zElicitationAcceptAction = object({
      content: record(string2(), zElicitationContentValue).nullish()
    });
    zCreateElicitationResponse = preserveCustomPayload(intersection(union([
      zElicitationAcceptAction.and(object({
        action: literal("accept")
      })),
      object({
        action: literal("decline")
      }),
      object({
        action: literal("cancel")
      }),
      excludeKnownTags(object({
        action: string2()
      }), "action", ["accept", "cancel", "decline"])
    ]), object({
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    })), "action", ["accept", "cancel", "decline"]);
    zMcpError = looseObject({
      code: int().min(-2147483648, {
        error: "Invalid value: Expected int32 to be >= -2147483648"
      }).max(2147483647, {
        error: "Invalid value: Expected int32 to be <= 2147483647"
      }),
      message: string2(),
      data: unknown().optional()
    });
    zMessageMcpResponse = union([
      object({
        result: unknown(),
        _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
      }),
      object({
        error: zMcpError,
        _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
      })
    ]);
    zClientResponse = union([
      object({
        id: zRequestId,
        result: union([
          zWriteTextFileResponse,
          zReadTextFileResponse,
          zRequestPermissionResponse,
          zCreateTerminalResponse,
          zTerminalOutputResponse,
          zReleaseTerminalResponse,
          zWaitForTerminalExitResponse,
          zKillTerminalResponse,
          zCreateElicitationResponse,
          zMessageMcpResponse,
          zExtResponse
        ])
      }),
      object({
        id: zRequestId,
        error: zError
      })
    ]);
    zCancelNotification = object({
      sessionId: zSessionId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zMessageMcpNotification = object({
      serverId: zMcpServerAcpId,
      requestId: zMcpRequestId,
      method: string2(),
      params: record(string2(), unknown()).nullish(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zClientNotification = object({
      method: string2(),
      params: union([zCancelNotification, zMessageMcpNotification, zExtNotification]).nullish()
    });
    zCancelRequestNotification = object({
      requestId: zRequestId,
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zInitializeProxyRequest = zInitializeRequest;
    zProxySuccessorRequest = object({
      method: string2(),
      params: unknown().optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zProxyRequest = object({
      id: zRequestId,
      method: string2(),
      params: union([zInitializeProxyRequest, zProxySuccessorRequest]).nullish()
    });
    zInitializeProxyResponse = zInitializeResponse;
    zProxySuccessorResponse = unknown();
    zProxyResponse = union([
      object({
        id: zRequestId,
        result: union([zInitializeProxyResponse, zProxySuccessorResponse])
      }),
      object({
        id: zRequestId,
        error: zError
      })
    ]);
    zProxySuccessorNotification = object({
      method: string2(),
      params: unknown().optional(),
      _meta: defaultOnError(record(string2(), unknown()).nullish(), () => void 0)
    });
    zProxyNotification = object({
      method: string2(),
      params: zProxySuccessorNotification.nullish()
    });
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/app-handlers.js
function parseParams(parser, params) {
  if (!parser) {
    return params;
  }
  if (typeof parser === "function") {
    return parser(params);
  }
  return parser.parse(params);
}
function sharedParamsParser(parser) {
  const results = /* @__PURE__ */ new WeakMap();
  return {
    /** Parses the params and shares the result with `parse`. */
    parseAndShare(params) {
      const result = parser.parse(params);
      results.set(params, result);
      return result;
    },
    /**
     * Returns the result shared for the params, or parses them when there is
     * none.
     */
    parse(params) {
      return results.get(params) ?? parser.parse(params);
    }
  };
}
function registerAppRequest(builder, spec, context, handler, serializeResponse, lifecycle) {
  const handle = async (params, responder, cx, method) => {
    try {
      const response = await handler(context(params, cx, responder.signal, responder.id, method));
      const sentResponse = serializeResponse ? serializeResponse(response) : response;
      lifecycle?.beforeResponse(params, sentResponse, cx);
      await responder.respond(sentResponse);
    } catch (error2) {
      lifecycle?.onError(cx, error2);
      throw error2;
    }
  };
  if (spec.method === "*") {
    builder.withFallbackHandler({
      handleMessage: async (message, cx) => {
        if (message.kind !== "request")
          return Handled.no(message);
        await handle(message.params, message.responder, cx, message.method);
        return Handled.yes();
      }
    });
  } else {
    builder.onReceiveRequest(spec.method, (params) => parseParams(spec.params, params), (params, responder, cx) => handle(params, responder, cx, spec.method));
  }
}
function registerAppNotification(builder, spec, context, handler) {
  if (spec.method === "*") {
    builder.withFallbackHandler({
      handleMessage: async (message, cx) => {
        if (message.kind !== "notification")
          return Handled.no(message);
        await handler(context(message.params, cx, cx.signal, message.method));
        return Handled.yes();
      }
    });
  } else {
    builder.onReceiveNotification(spec.method, (params) => parseParams(spec.params, params), (params, cx) => handler(context(params, cx, cx.signal, spec.method)));
  }
}
var init_app_handlers = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/app-handlers.js"() {
    init_jsonrpc();
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/connection-access.js
var connectionContextOf;
var init_connection_access = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/core/connection-access.js"() {
    connectionContextOf = /* @__PURE__ */ Symbol("connectionContextOf");
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/bindings.js
function agentInitializationGate(enabled) {
  return {
    handleMessage(message, cx) {
      if (message.kind !== "request" || !enabled() || initializedConnections.has(cx)) {
        return Handled.no(message);
      }
      if (message.method !== AGENT_METHODS.initialize) {
        return message.responder.respondWithError(RequestError.invalidRequest(void 0, `ACP connection must be initialized before '${message.method}'`)).then(() => Handled.yes());
      }
      const { responder } = message;
      return Handled.no({
        ...message,
        responder: new RequestResponder(responder.id, (result) => {
          if ("result" in result) {
            initializedConnections.add(cx);
          }
          return responder.respondWithResult(result);
        }, responder.signal)
      });
    },
    describe: () => "agent-initialization"
  };
}
function emptyObjectResponse(response) {
  return response ?? {};
}
function isStream(value) {
  return typeof value === "object" && value !== null && "readable" in value && "writable" in value;
}
function memoryStreamPair() {
  const leftToRight = new TransformStream();
  const rightToLeft = new TransformStream();
  return [
    {
      readable: rightToLeft.readable,
      writable: leftToRight.writable
    },
    {
      readable: leftToRight.readable,
      writable: rightToLeft.writable
    }
  ];
}
function agentConnection(connection, connectHandlers = []) {
  return new AgentConnectionHandle(connection, connectHandlers);
}
function clientConnection(connection, connectHandlers = []) {
  return new ClientConnectionHandle(connection, connectHandlers);
}
function cloneNewSessionRequest(request) {
  return {
    ...request,
    additionalDirectories: request.additionalDirectories ? [...request.additionalDirectories] : void 0,
    mcpServers: [...request.mcpServers]
  };
}
function requestSpec(method, params, mapResponse) {
  return {
    method,
    // Match Rust's empty-payload handling without bypassing required fields.
    params: (value) => parseParams(params, value ?? {}),
    mapResponse
  };
}
function notificationSpec(method, params) {
  return { method, params };
}
function specsByMethod(specs) {
  const byMethod = {};
  for (const spec of Object.values(specs)) {
    byMethod[spec.method] = spec;
  }
  return byMethod;
}
function agentRequestContext(params, client, signal, requestId, method) {
  return {
    method,
    params,
    requestId,
    signal,
    client
  };
}
function agentNotificationContext(params, client, signal, method) {
  return {
    method,
    params,
    signal,
    client
  };
}
function clientRequestContext(params, agent, signal, requestId, method) {
  return {
    method,
    params,
    requestId,
    signal,
    agent
  };
}
function clientNotificationContext(params, agent, signal, method) {
  return {
    method,
    params,
    signal,
    agent
  };
}
function sessionUpdateRouter(cx) {
  let router = sessionUpdateRouters.get(cx);
  if (!router) {
    router = new SessionUpdateRouter();
    sessionUpdateRouters.set(cx, router);
  }
  return router;
}
function runConnectHandlers(connection, handlers) {
  for (const handler of handlers) {
    let result;
    try {
      result = handler(connection);
    } catch (error2) {
      connection.close(error2);
      throw error2;
    }
    void Promise.resolve(result).catch((error2) => {
      connection.close(error2);
    });
  }
}
var initializedConnections, startActiveSession, AcpContext, AgentContext, ClientContext, AcpConnectionHandle, AgentConnectionHandle, ClientConnectionHandle, AsyncQueue, SessionBuilder, ActiveSession, agentRequestSpecs, agentNotificationSpecs, clientRequestSpecs, sessionUpdateParser, clientNotificationSpecs, agentRequestSpecsByMethod, agentNotificationSpecsByMethod, clientRequestSpecsByMethod, clientNotificationSpecsByMethod, SessionUpdateRouter, sessionUpdateRouters, appBuilder, runAgentConnectHandlers, runClientConnectHandlers, AgentApp, ClientApp, TerminalHandle;
var init_bindings = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/bindings.js"() {
    init_schema();
    init_zod_gen();
    init_app_handlers();
    init_connection_access();
    init_jsonrpc();
    initializedConnections = /* @__PURE__ */ new WeakSet();
    startActiveSession = /* @__PURE__ */ Symbol("startActiveSession");
    AcpContext = class {
      cx;
      currentRequestId;
      /** @internal */
      constructor(cx, currentRequestId) {
        this.cx = cx;
        this.currentRequestId = currentRequestId;
      }
      /**
       * JSON-RPC id of the request currently being handled.
       *
       * This is `undefined` for notification handlers and for contexts created
       * outside an inbound request, such as `connect(...)` and `connectWith(...)`.
       */
      get requestId() {
        return this.currentRequestId;
      }
      /** @internal */
      get connectionContext() {
        return this.cx;
      }
      /** @hidden SDK helpers use this to identify the connection. */
      [connectionContextOf]() {
        return this.cx;
      }
      /** @internal */
      sendRequest(method, params, mapResponse, options) {
        return this.cx.sendRequest(method, params, mapResponse, options);
      }
      /** @internal */
      sendNotification(method, params) {
        return this.cx.sendNotification(method, params);
      }
      /** @internal */
      addDynamicHandler(handler) {
        return this.cx.addDynamicHandler(handler);
      }
    };
    AgentContext = class _AgentContext extends AcpContext {
      constructor(cx, requestId) {
        super(cx, requestId);
      }
      /** @internal */
      static create(cx, requestId) {
        return new _AgentContext(cx, requestId);
      }
      /**
       * Executes a command in a new client terminal.
       *
       * Returns a handle for reading output, waiting for exit, killing the command,
       * and releasing the terminal. Check the client's terminal capability first.
       * Use `await using` or call `release()` when finished.
       */
      async createTerminal(params, options) {
        const response = await this.request(CLIENT_METHODS.terminal_create, params, options);
        return TerminalHandle.create(response.terminalId, params.sessionId, this.connectionContext);
      }
      request(method, params, options) {
        const spec = clientRequestSpecsByMethod[method];
        return this.sendRequest(method, params, spec?.mapResponse, options);
      }
      notify(method, params) {
        return this.sendNotification(method, params);
      }
    };
    ClientContext = class _ClientContext extends AcpContext {
      constructor(cx, requestId) {
        super(cx, requestId);
      }
      /** @internal */
      static create(cx, requestId) {
        return new _ClientContext(cx, requestId);
      }
      /** @internal */
      [startActiveSession](params, options) {
        return this.sendRequest(AGENT_METHODS.session_new, params, (response) => this.attachSession(response), options);
      }
      buildSession(cwdOrRequest) {
        if (typeof cwdOrRequest === "string") {
          return SessionBuilder.create(this, {
            cwd: cwdOrRequest,
            mcpServers: []
          });
        }
        return SessionBuilder.create(this, cwdOrRequest);
      }
      /**
       * Builds active-session helpers around a `session/new` response.
       */
      attachSession(response) {
        const updates = new AsyncQueue();
        const closeSignal = this.connectionContext.signal;
        const failUpdatesOnClose = () => {
          updates.fail(closeSignal.reason ?? new Error("ACP connection closed"));
        };
        if (closeSignal.aborted) {
          failUpdatesOnClose();
        } else {
          closeSignal.addEventListener("abort", failUpdatesOnClose);
        }
        const sessionRegistration = sessionUpdateRouter(this.connectionContext).attach(response, updates);
        const closeRegistration = new HandlerRegistration(() => {
          closeSignal.removeEventListener("abort", failUpdatesOnClose);
        });
        return ActiveSession.create(this, response, updates, [
          sessionRegistration,
          closeRegistration
        ]);
      }
      request(method, params, options) {
        const spec = agentRequestSpecsByMethod[method];
        return treatSessionNotFoundAsSuccess(method, this.sendRequest(method, params, spec?.mapResponse, options), () => spec?.mapResponse ? spec.mapResponse({}) : {});
      }
      notify(method, params) {
        return this.sendNotification(method, params);
      }
    };
    AcpConnectionHandle = class {
      connection;
      constructor(connection) {
        this.connection = connection;
      }
      get signal() {
        return this.connection.signal;
      }
      get closed() {
        return this.connection.closed;
      }
      close(error2) {
        this.connection.close(error2);
      }
    };
    AgentConnectionHandle = class extends AcpConnectionHandle {
      connectHandlers;
      client;
      didStartConnectHandlers = false;
      constructor(connection, connectHandlers = []) {
        super(connection);
        this.connectHandlers = connectHandlers;
        this.client = AgentContext.create(connection.getContext());
      }
      /** @internal */
      startConnectHandlers() {
        if (this.didStartConnectHandlers) {
          return;
        }
        this.didStartConnectHandlers = true;
        runConnectHandlers(this, this.connectHandlers);
      }
    };
    ClientConnectionHandle = class extends AcpConnectionHandle {
      connectHandlers;
      agent;
      didStartConnectHandlers = false;
      constructor(connection, connectHandlers = []) {
        super(connection);
        this.connectHandlers = connectHandlers;
        this.agent = ClientContext.create(connection.getContext());
      }
      /** @internal */
      startConnectHandlers() {
        if (this.didStartConnectHandlers) {
          return;
        }
        this.didStartConnectHandlers = true;
        runConnectHandlers(this, this.connectHandlers);
      }
    };
    AsyncQueue = class {
      values = [];
      waiters = [];
      failed = false;
      failure;
      enqueue(value) {
        if (this.failed) {
          return;
        }
        const waiter = this.waiters.shift();
        if (waiter) {
          waiter.resolve(value);
        } else {
          this.values.push({ kind: "value", value });
        }
      }
      reject(error2) {
        if (this.failed) {
          return;
        }
        if (this.waiters.length > 0) {
          for (const waiter of this.waiters.splice(0)) {
            waiter.reject(error2);
          }
          return;
        }
        this.values.push({ kind: "error", error: error2 });
      }
      clearErrors() {
        this.values = this.values.filter((entry) => entry.kind === "value");
      }
      fail(error2) {
        if (this.failed) {
          return;
        }
        this.failed = true;
        this.failure = error2;
        for (const waiter of this.waiters.splice(0)) {
          waiter.reject(error2);
        }
      }
      next() {
        if (this.values.length > 0) {
          const entry = this.values.shift();
          if (entry.kind === "error") {
            return Promise.reject(entry.error);
          }
          return Promise.resolve(entry.value);
        }
        if (this.failed) {
          return Promise.reject(this.failure);
        }
        return new Promise((resolve12, reject) => {
          this.waiters.push({ resolve: resolve12, reject });
        });
      }
    };
    SessionBuilder = class _SessionBuilder {
      cx;
      request;
      constructor(cx, request) {
        this.cx = cx;
        this.request = cloneNewSessionRequest(request);
      }
      /** @internal */
      static create(cx, request) {
        return new _SessionBuilder(cx, request);
      }
      /**
       * Returns the `session/new` request that will be sent.
       *
       * The returned object is a defensive copy, so mutating it does not change the
       * builder.
       */
      toRequest() {
        return cloneNewSessionRequest(this.request);
      }
      /**
       * Replaces the additional workspace roots for this session.
       *
       * `additionalDirectories` expand the session's file-system scope without
       * changing `cwd`. Each path should be absolute.
       */
      withAdditionalDirectories(additionalDirectories) {
        this.request = {
          ...this.request,
          additionalDirectories: [...additionalDirectories]
        };
        return this;
      }
      /**
       * Adds one MCP server to the `session/new` request.
       */
      withMcpServer(mcpServer) {
        this.request = {
          ...this.request,
          mcpServers: [...this.request.mcpServers, mcpServer]
        };
        return this;
      }
      /**
       * Starts the session and returns an `ActiveSession` for prompting and reading
       * updates.
       *
       * Call `dispose()` on the returned session when you no longer need update
       * routing, or use `withSession(...)` to scope disposal automatically.
       */
      async start(options) {
        return this.cx[startActiveSession](this.toRequest(), options);
      }
      /**
       * Starts the session, runs `op`, and disposes the active-session update
       * routing when `op` finishes or throws.
       */
      async withSession(op) {
        const session2 = await this.start();
        try {
          return await op(session2);
        } finally {
          session2.dispose();
        }
      }
    };
    ActiveSession = class _ActiveSession {
      cx;
      sessionResponse;
      updates;
      registrations;
      constructor(cx, sessionResponse, updates, registrations) {
        this.cx = cx;
        this.sessionResponse = sessionResponse;
        this.updates = updates;
        this.registrations = registrations;
      }
      /** @internal */
      static create(cx, sessionResponse, updates, registrations) {
        return new _ActiveSession(cx, sessionResponse, updates, registrations);
      }
      /**
       * Session ID returned by `session/new`.
       */
      get sessionId() {
        return this.sessionResponse.sessionId;
      }
      /**
       * Mode state returned when the session was created, if the agent provided it.
       */
      get modes() {
        return this.sessionResponse.modes;
      }
      /**
       * Metadata returned when the session was created.
       */
      get meta() {
        return this.sessionResponse._meta;
      }
      /**
       * Full response returned by `session/new`.
       */
      get newSessionResponse() {
        return this.sessionResponse;
      }
      /**
       * Sends a prompt to this session.
       *
       * Strings are converted to one text content block. A single content block is
       * wrapped in an array. The returned promise resolves with the final
       * `PromptResponse`, and the same completion is also queued as a `stop`
       * message for `nextUpdate()`.
       */
      prompt(prompt, options) {
        this.updates.clearErrors();
        const response = this.cx.request(AGENT_METHODS.session_prompt, {
          sessionId: this.sessionId,
          prompt: this.promptBlocks(prompt)
        }, options);
        void response.then((value) => {
          this.updates.enqueue({
            kind: "stop",
            response: value,
            stopReason: value.stopReason
          });
        }, (error2) => {
          this.updates.reject(error2);
        });
        return response;
      }
      /**
       * Reads the next update or stop message for this session.
       */
      nextUpdate() {
        return this.updates.next();
      }
      /**
       * Reads text chunks until the current prompt turn stops.
       *
       * Only `agent_message_chunk` updates with text content are appended. Other
       * update types are ignored by this helper; use `nextUpdate()` when you need
       * tool calls, plans, or the final `PromptResponse`.
       */
      async readText() {
        let output = "";
        for (; ; ) {
          const message = await this.nextUpdate();
          if (message.kind === "stop") {
            return output;
          }
          const { update } = message;
          if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
            output += update.content.text;
          }
        }
      }
      /**
       * Stops routing updates to this active-session helper.
       *
       * This does not close the ACP session on the agent. Use `ClientContext`
       * session lifecycle methods when the protocol session itself should be closed
       * or deleted.
       */
      dispose() {
        for (const registration of this.registrations.splice(0)) {
          registration.dispose();
        }
        this.updates.fail(new Error("Active session disposed"));
      }
      /**
       * Supports explicit resource management with `using`.
       */
      [Symbol.dispose]() {
        this.dispose();
      }
      promptBlocks(prompt) {
        if (typeof prompt === "string") {
          return [{ type: "text", text: prompt }];
        }
        if (Array.isArray(prompt)) {
          return prompt;
        }
        return [prompt];
      }
    };
    agentRequestSpecs = {
      initialize: requestSpec(AGENT_METHODS.initialize, zInitializeRequest),
      newSession: requestSpec(AGENT_METHODS.session_new, zNewSessionRequest),
      loadSession: requestSpec(AGENT_METHODS.session_load, zLoadSessionRequest, emptyObjectResponse),
      unstable_forkSession: requestSpec(AGENT_METHODS.session_fork, zForkSessionRequest),
      listSessions: requestSpec(AGENT_METHODS.session_list, zListSessionsRequest),
      deleteSession: requestSpec(AGENT_METHODS.session_delete, zDeleteSessionRequest, emptyObjectResponse),
      unstable_archiveSession: requestSpec(AGENT_METHODS.session_archive, zArchiveSessionRequest, emptyObjectResponse),
      unstable_unarchiveSession: requestSpec(AGENT_METHODS.session_unarchive, zUnarchiveSessionRequest, emptyObjectResponse),
      unstable_sessionStatus: requestSpec(AGENT_METHODS.session_status, zSessionStatusRequest),
      unstable_sessionOptions: requestSpec(AGENT_METHODS.session_options, zSessionOptionsRequest),
      unstable_setSessionTitle: requestSpec(AGENT_METHODS.session_set_title, zSetSessionTitleRequest),
      resumeSession: requestSpec(AGENT_METHODS.session_resume, zResumeSessionRequest),
      closeSession: requestSpec(AGENT_METHODS.session_close, zCloseSessionRequest, emptyObjectResponse),
      setSessionMode: requestSpec(AGENT_METHODS.session_set_mode, zSetSessionModeRequest, emptyObjectResponse),
      setSessionConfigOption: requestSpec(AGENT_METHODS.session_set_config_option, zSetSessionConfigOptionRequest),
      authenticate: requestSpec(AGENT_METHODS.authenticate, zAuthenticateRequest, emptyObjectResponse),
      unstable_listProviders: requestSpec(AGENT_METHODS.providers_list, zListProvidersRequest),
      unstable_setProvider: requestSpec(AGENT_METHODS.providers_set, zSetProviderRequest, emptyObjectResponse),
      unstable_disableProvider: requestSpec(AGENT_METHODS.providers_disable, zDisableProviderRequest, emptyObjectResponse),
      logout: requestSpec(AGENT_METHODS.logout, zLogoutRequest, emptyObjectResponse),
      authStatus: requestSpec(AGENT_METHODS.auth_status, zAuthStatusRequest, (response) => zAuthStatusResponse.parse(response)),
      unstable_quotaStatus: requestSpec(AGENT_METHODS.quota_status, zQuotaStatusRequest, (response) => zQuotaStatusResponse.parse(response)),
      prompt: requestSpec(AGENT_METHODS.session_prompt, zPromptRequest)
    };
    agentNotificationSpecs = {
      cancel: notificationSpec(AGENT_METHODS.session_cancel, zCancelNotification),
      unstable_messageMcp: notificationSpec(AGENT_METHODS.mcp_message, zMessageMcpNotification)
    };
    clientRequestSpecs = {
      requestPermission: requestSpec(CLIENT_METHODS.session_request_permission, zRequestPermissionRequest),
      writeTextFile: requestSpec(CLIENT_METHODS.fs_write_text_file, zWriteTextFileRequest, emptyObjectResponse),
      readTextFile: requestSpec(CLIENT_METHODS.fs_read_text_file, zReadTextFileRequest),
      createTerminal: requestSpec(CLIENT_METHODS.terminal_create, zCreateTerminalRequest),
      terminalOutput: requestSpec(CLIENT_METHODS.terminal_output, zTerminalOutputRequest),
      releaseTerminal: requestSpec(CLIENT_METHODS.terminal_release, zReleaseTerminalRequest, emptyObjectResponse),
      waitForTerminalExit: requestSpec(CLIENT_METHODS.terminal_wait_for_exit, zWaitForTerminalExitRequest),
      killTerminal: requestSpec(CLIENT_METHODS.terminal_kill, zKillTerminalRequest, emptyObjectResponse),
      createElicitation: requestSpec(CLIENT_METHODS.elicitation_create, zCreateElicitationRequest),
      unstable_messageMcp: requestSpec(CLIENT_METHODS.mcp_message, zMessageMcpRequest)
    };
    sessionUpdateParser = sharedParamsParser(zSessionNotification);
    clientNotificationSpecs = {
      sessionUpdate: notificationSpec(CLIENT_METHODS.session_update, sessionUpdateParser),
      completeElicitation: notificationSpec(CLIENT_METHODS.elicitation_complete, zCompleteElicitationNotification),
      authStatusUpdate: notificationSpec(CLIENT_METHODS.auth_status_update, zAuthStatusUpdateNotification),
      unstable_quotaStatusUpdate: notificationSpec(CLIENT_METHODS.quota_status_update, zQuotaStatusUpdateNotification)
    };
    agentRequestSpecsByMethod = specsByMethod(agentRequestSpecs);
    agentNotificationSpecsByMethod = specsByMethod(agentNotificationSpecs);
    clientRequestSpecsByMethod = specsByMethod(clientRequestSpecs);
    clientNotificationSpecsByMethod = specsByMethod(clientNotificationSpecs);
    SessionUpdateRouter = class {
      activeSessions = /* @__PURE__ */ new Map();
      handleMessage(message) {
        if (message.kind !== "notification" || message.method !== CLIENT_METHODS.session_update) {
          return Handled.no(message);
        }
        const notification = sessionUpdateParser.parseAndShare(message.params);
        const update = {
          kind: "session_update",
          notification,
          update: notification.update
        };
        const activeSessions = this.activeSessions.get(notification.sessionId);
        if (activeSessions && activeSessions.size > 0) {
          for (const session2 of activeSessions) {
            session2.enqueue(update);
          }
        }
        return Handled.no(message);
      }
      attach(response, updates) {
        const sessions = this.activeSessions.get(response.sessionId) ?? /* @__PURE__ */ new Set();
        sessions.add(updates);
        this.activeSessions.set(response.sessionId, sessions);
        return new HandlerRegistration(() => {
          sessions.delete(updates);
          if (sessions.size === 0) {
            this.activeSessions.delete(response.sessionId);
          }
        });
      }
    };
    sessionUpdateRouters = /* @__PURE__ */ new WeakMap();
    appBuilder = /* @__PURE__ */ Symbol("appBuilder");
    runAgentConnectHandlers = /* @__PURE__ */ Symbol("runAgentConnectHandlers");
    runClientConnectHandlers = /* @__PURE__ */ Symbol("runClientConnectHandlers");
    AgentApp = class {
      builder = Connection.builder();
      connectHandlers = [];
      fallbackKinds = /* @__PURE__ */ new Set();
      hasInitializeHandler = false;
      constructor(options = {}) {
        this.builder.withHandler(agentInitializationGate(() => this.hasInitializeHandler));
        if (options.name) {
          this.builder.name(options.name);
        }
      }
      /** @internal */
      [appBuilder]() {
        return this.builder;
      }
      /** @internal */
      [runAgentConnectHandlers](connection) {
        runConnectHandlers(connection, this.connectHandlers);
      }
      connect(target, options = {}) {
        return this.connectConnection(target, options).connection;
      }
      /**
       * Connects this agent app to a stream or client app for the lifetime of `op`.
       *
       * The callback receives an `AgentContext` for calling client-side methods.
       * When `op` resolves or rejects, the connection is closed.
       */
      connectWith(target, op) {
        const { rawConnection, connection } = this.connectConnection(target);
        return rawConnection.runUntil(() => op(connection.client));
      }
      /**
       * Registers a handler that runs when this agent app opens a connection.
       *
       * Use this for connection-scoped work that needs to call client-side ACP
       * methods outside an inbound request handler, or to set up per-connection
       * state that the request handlers use.
       *
       * Handlers are called synchronously in registration order and are not
       * awaited. A handler that throws or rejects closes the connection. When they
       * are called depends on who opens the connection:
       *
       * - `connect(...)` and `connectWith(...)` call them before the connection
       *   handles its first inbound message, and so does the experimental
       *   `AgentProtocolRouter`'s `connect(...)` when it routes to this app. Only
       *   the work a handler does before its first `await` is guaranteed to come
       *   first.
       * - The experimental `AcpServer` calls them after the client has completed
       *   `initialize`, so messages they send cannot replace the initialize
       *   response. Request handlers, including `initialize`, can run before them.
       */
      onConnect(handler) {
        this.connectHandlers.push(handler);
        return this;
      }
      onRequest(method, handlerOrParams, handler) {
        if (method === "*") {
          if (handler)
            throw new Error("Wildcard handlers receive raw params; omit the parser.");
          if (this.fallbackKinds.has("request"))
            throw new Error("A request fallback is already registered.");
          this.fallbackKinds.add("request");
          return this.request({ method }, handlerOrParams);
        }
        if (handler) {
          return this.request({ method, params: handlerOrParams }, handler);
        }
        const spec = agentRequestSpecsByMethod[method];
        if (!spec) {
          throw new Error(`Unknown ACP request method '${method}'. Pass a params parser for custom methods.`);
        }
        if (method === AGENT_METHODS.initialize) {
          this.hasInitializeHandler = true;
        }
        return this.request(spec, handlerOrParams);
      }
      onNotification(method, handlerOrParams, handler) {
        if (method === "*") {
          if (handler)
            throw new Error("Wildcard handlers receive raw params; omit the parser.");
          if (this.fallbackKinds.has("notification"))
            throw new Error("A notification fallback is already registered.");
          this.fallbackKinds.add("notification");
          return this.notification({ method }, handlerOrParams);
        }
        if (handler) {
          return this.notification({ method, params: handlerOrParams }, handler);
        }
        const spec = agentNotificationSpecsByMethod[method];
        if (!spec) {
          throw new Error(`Unknown ACP notification method '${method}'. Pass a params parser for custom methods.`);
        }
        return this.notification(spec, handlerOrParams);
      }
      request(spec, handler) {
        registerAppRequest(this.builder, spec, (params, cx, signal, requestId, method) => agentRequestContext(params, AgentContext.create(cx, requestId), signal, requestId, method), handler, spec.mapResponse);
        return this;
      }
      notification(spec, handler) {
        registerAppNotification(this.builder, spec, (params, cx, signal, method) => agentNotificationContext(params, AgentContext.create(cx), signal, method), handler);
        return this;
      }
      connectConnection(target, options = {}) {
        if (isStream(target)) {
          const state2 = this.openStreamConnection(target);
          if (!options.deferConnectHandlers) {
            this[runAgentConnectHandlers](state2.connection);
          }
          return state2;
        }
        const [thisStream, peerStream] = memoryStreamPair();
        const peerRawConnection = target[appBuilder]().connect(peerStream);
        const peerConnection = clientConnection(peerRawConnection);
        const state = this.openStreamConnection(thisStream);
        void state.rawConnection.closed.then(() => peerRawConnection.closeFromPeer());
        void peerRawConnection.closed.then(() => state.rawConnection.closeFromPeer());
        try {
          target[runClientConnectHandlers](peerConnection);
          this[runAgentConnectHandlers](state.connection);
        } catch (error2) {
          peerConnection.close(error2);
          state.connection.close(error2);
          throw error2;
        }
        return state;
      }
      openStreamConnection(stream) {
        const rawConnection = this.builder.connect(stream);
        return {
          rawConnection,
          connection: agentConnection(rawConnection, this.connectHandlers)
        };
      }
    };
    ClientApp = class {
      builder = Connection.builder();
      connectHandlers = [];
      fallbackKinds = /* @__PURE__ */ new Set();
      constructor(options = {}) {
        if (options.name) {
          this.builder.name(options.name);
        }
        this.builder.withHandler({
          handleMessage: (message, cx) => sessionUpdateRouter(cx).handleMessage(message),
          describe: () => "client-session-update-router"
        });
      }
      /** @internal */
      [appBuilder]() {
        return this.builder;
      }
      /** @internal */
      [runClientConnectHandlers](connection) {
        runConnectHandlers(connection, this.connectHandlers);
      }
      connect(target) {
        return this.connectConnection(target).connection;
      }
      /**
       * Connects this client app to a stream or agent app for the lifetime of `op`.
       *
       * The callback receives a `ClientContext` for calling agent-side methods.
       * When `op` resolves or rejects, the connection is closed.
       */
      connectWith(target, op) {
        const { rawConnection, connection } = this.connectConnection(target);
        return rawConnection.runUntil(() => op(connection.agent));
      }
      /**
       * Registers a handler that runs when this client app opens a connection.
       *
       * Use this for connection-scoped work that needs to call agent-side ACP
       * methods outside an inbound request handler.
       */
      onConnect(handler) {
        this.connectHandlers.push(handler);
        return this;
      }
      onRequest(method, handlerOrParams, handler) {
        if (method === "*") {
          if (handler)
            throw new Error("Wildcard handlers receive raw params; omit the parser.");
          if (this.fallbackKinds.has("request"))
            throw new Error("A request fallback is already registered.");
          this.fallbackKinds.add("request");
          return this.request({ method }, handlerOrParams);
        }
        if (handler) {
          return this.request({ method, params: handlerOrParams }, handler);
        }
        const spec = clientRequestSpecsByMethod[method];
        if (!spec) {
          throw new Error(`Unknown ACP request method '${method}'. Pass a params parser for custom methods.`);
        }
        return this.request(spec, handlerOrParams);
      }
      onNotification(method, handlerOrParams, handler) {
        if (method === "*") {
          if (handler)
            throw new Error("Wildcard handlers receive raw params; omit the parser.");
          if (this.fallbackKinds.has("notification"))
            throw new Error("A notification fallback is already registered.");
          this.fallbackKinds.add("notification");
          return this.notification({ method }, handlerOrParams);
        }
        if (handler) {
          return this.notification({ method, params: handlerOrParams }, handler);
        }
        const spec = clientNotificationSpecsByMethod[method];
        if (!spec) {
          throw new Error(`Unknown ACP notification method '${method}'. Pass a params parser for custom methods.`);
        }
        return this.notification(spec, handlerOrParams);
      }
      request(spec, handler) {
        registerAppRequest(this.builder, spec, (params, cx, signal, requestId, method) => clientRequestContext(params, ClientContext.create(cx, requestId), signal, requestId, method), handler, spec.mapResponse);
        return this;
      }
      notification(spec, handler) {
        registerAppNotification(this.builder, spec, (params, cx, signal, method) => clientNotificationContext(params, ClientContext.create(cx), signal, method), handler);
        return this;
      }
      connectConnection(target) {
        if (isStream(target)) {
          const state2 = this.openStreamConnection(target);
          this[runClientConnectHandlers](state2.connection);
          return state2;
        }
        const [thisStream, peerStream] = memoryStreamPair();
        const peerRawConnection = target[appBuilder]().connect(peerStream);
        const peerConnection = agentConnection(peerRawConnection);
        const state = this.openStreamConnection(thisStream);
        void state.rawConnection.closed.then(() => peerRawConnection.closeFromPeer());
        void peerRawConnection.closed.then(() => state.rawConnection.closeFromPeer());
        try {
          target[runAgentConnectHandlers](peerConnection);
          this[runClientConnectHandlers](state.connection);
        } catch (error2) {
          peerConnection.close(error2);
          state.connection.close(error2);
          throw error2;
        }
        return state;
      }
      openStreamConnection(stream) {
        const rawConnection = this.builder.connect(stream);
        return {
          rawConnection,
          connection: clientConnection(rawConnection, this.connectHandlers)
        };
      }
    };
    TerminalHandle = class _TerminalHandle {
      /**
       * Terminal identifier returned by `terminal/create`.
       */
      id;
      sessionId;
      connection;
      constructor(id, sessionId, conn) {
        this.id = id;
        this.sessionId = sessionId;
        this.connection = conn;
      }
      /** @internal */
      static create(id, sessionId, conn) {
        return new _TerminalHandle(id, sessionId, conn);
      }
      /**
       * Gets the current terminal output without waiting for the command to exit.
       */
      currentOutput() {
        return this.connection.sendRequest(CLIENT_METHODS.terminal_output, {
          sessionId: this.sessionId,
          terminalId: this.id
        });
      }
      /**
       * Waits for the terminal command to complete and returns its exit status.
       */
      waitForExit() {
        return this.connection.sendRequest(CLIENT_METHODS.terminal_wait_for_exit, {
          sessionId: this.sessionId,
          terminalId: this.id
        });
      }
      /**
       * Kills the terminal command without releasing the terminal.
       *
       * The terminal remains valid after killing, allowing you to:
       * - Get the final output with `currentOutput()`
       * - Check the exit status
       * - Release the terminal when done
       *
       * Useful for implementing timeouts or cancellation.
       */
      kill() {
        return this.connection.sendRequest(CLIENT_METHODS.terminal_kill, {
          sessionId: this.sessionId,
          terminalId: this.id
        }, emptyObjectResponse);
      }
      /**
       * Releases the terminal and frees all associated resources.
       *
       * If the command is still running, it will be killed.
       * After release, the terminal ID becomes invalid and cannot be used
       * with other terminal methods.
       *
       * Tool calls that already reference this terminal will continue to
       * display its output.
       *
       * **Important:** Always call this method when done with the terminal.
       */
      release() {
        return this.connection.sendRequest(CLIENT_METHODS.terminal_release, {
          sessionId: this.sessionId,
          terminalId: this.id
        }, emptyObjectResponse);
      }
      /**
       * Releases the terminal when used with `await using`.
       */
      async [Symbol.asyncDispose]() {
        await this.release();
      }
    };
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/acp.js
function ndJsonStream2(output, input, options) {
  return ndJsonStream(output, input, options);
}
var init_acp = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/acp.js"() {
    init_stream();
    init_bindings();
    init_jsonrpc();
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/mcp.js
var init_mcp = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/mcp.js"() {
  }
});

// node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/acp.js
var init_acp2 = __esm({
  "node_modules/.pnpm/@agentclientprotocol+sdk@2.13.2_@modelcontextprotocol+server@2.4.0_zod@3.25.76/node_modules/@agentclientprotocol/sdk/dist/v1/unstable/acp.js"() {
    init_acp();
    init_mcp();
  }
});

// src/adapters/types.ts
function isSafeModelId(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(value);
}
function isSafeEffort(value) {
  return typeof value === "string" && /^(?:none|minimal|low|medium|high|extra|xhigh|max)$/.test(value);
}
function isClaudeEffort(value) {
  return typeof value === "string" && /^(?:low|medium|high|xhigh|max)$/.test(value);
}
function normalizeModelSelection(provider, model, effort) {
  if (model !== void 0 && !isSafeModelId(model)) throw new Error("Invalid model ID.");
  if (effort !== void 0 && !isSafeEffort(effort)) throw new Error("Invalid effort.");
  if (provider === "antigravity" && model) {
    const parts = /^(.+)-(low|medium|high|extra|xhigh|max)$/.exec(model);
    if (parts) {
      if (effort !== void 0 && effort !== parts[2]) throw new Error("Model and effort disagree.");
      model = parts[1];
      effort = parts[2];
    }
  }
  return { ...model && { model }, ...effort && { effort } };
}
function isValidAgentLabel(label) {
  return typeof label === "string" && AGENT_LABEL_PATTERN.test(label) && label.slice(1, -1).trim().length > 0;
}
function formatHarnessAgentTitle(agentLabel, summary) {
  if (!isValidAgentLabel(agentLabel)) {
    throw new Error(
      `Invalid harness agentLabel '${agentLabel}'. Expected a bracketed label such as '[Antigravity]'.`
    );
  }
  const trimmed = summary.trim();
  if (!trimmed) {
    return agentLabel;
  }
  if (trimmed === agentLabel || trimmed.startsWith(`${agentLabel} `)) {
    return trimmed;
  }
  return `${agentLabel} ${trimmed}`;
}
var AGENT_LABEL_PATTERN;
var init_types2 = __esm({
  "src/adapters/types.ts"() {
    "use strict";
    AGENT_LABEL_PATTERN = /^\[[^\]]+\]$/;
  }
});

// src/codex/rpc.ts
import { createInterface } from "node:readline";
function fields(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Codex response.");
  return value;
}
function identifier(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid Codex identifier.");
  return value;
}
var AppServer;
var init_rpc = __esm({
  "src/codex/rpc.ts"() {
    "use strict";
    init_acp2();
    AppServer = class {
      constructor(child) {
        this.child = child;
        const lines = createInterface({ input: child.stdout });
        const stop = () => {
          if (this.stopped) return;
          this.stopped = true;
          for (const pending of this.pending.values()) pending.reject(new Error("Codex disconnected."));
          this.pending.clear();
          this.onDisconnect?.();
        };
        child.once("error", stop);
        child.stdin.once("error", stop);
        const consume = async () => {
          for await (const line of lines) {
            if (this.stopped) break;
            if (!line.trim()) continue;
            this.receive(fields(JSON.parse(line)));
          }
        };
        void consume().then(stop, stop);
      }
      child;
      sequence = 0;
      pending = /* @__PURE__ */ new Map();
      stopped = false;
      onNotification;
      onRequest;
      onDisconnect;
      send(frame) {
        if (!this.stopped && !this.child.stdin.writableEnded) {
          this.child.stdin.write(JSON.stringify(frame) + "\n");
        }
      }
      receive({ id, method, params, result, error: error2 }) {
        if (typeof method === "string") {
          const payload = fields(params ?? {});
          if (id === void 0) return this.onNotification?.(method, payload);
          if (typeof id !== "number" && typeof id !== "string") throw new Error("Invalid request ID.");
          void this.answer(id, method, payload);
          return;
        }
        if (typeof id !== "number") return;
        const request = this.pending.get(id);
        if (!request) return;
        if (error2) {
          request.reject(fields(error2).code === -32e3 ? RequestError.authRequired() : new Error("Codex request failed."));
        } else {
          request.resolve(fields(result ?? {}));
        }
        this.pending.delete(id);
      }
      async answer(id, method, params) {
        try {
          if (!this.onRequest) throw new Error();
          const result = await this.onRequest(method, params);
          this.send({ id, result });
        } catch {
          this.send({ id, error: { code: -32601, message: "Unsupported request." } });
        }
      }
      request(method, params) {
        return new Promise((resolve12, reject) => {
          if (this.stopped) throw new Error("Codex disconnected.");
          const id = ++this.sequence;
          this.pending.set(id, { resolve: resolve12, reject });
          this.send({ id, method, params });
        });
      }
      async initialize(capabilities) {
        const result = await this.request("initialize", {
          clientInfo: { name: "factory_external_acp", title: "Factory External ACP", version: "0.5.5" },
          capabilities
        });
        identifier(result.userAgent);
        this.send({ method: "initialized" });
      }
    };
  }
});

// src/codex/models.ts
function catalogEntry(item) {
  const id = identifier(item.id);
  const info = { provider: "codex", id, displayName: identifier(item.displayName ?? id) };
  if (typeof item.isDefault === "boolean") info.isDefault = item.isDefault;
  if (Array.isArray(item.supportedReasoningEfforts)) {
    const levels = item.supportedReasoningEfforts.map((x) => identifier(fields(x).reasoningEffort));
    info.supportedEfforts = [...new Set(levels.filter(isSafeEffort))];
    if (typeof item.defaultReasoningEffort === "string" && info.supportedEfforts.includes(item.defaultReasoningEffort)) {
      info.defaultEffort = item.defaultReasoningEffort;
    }
  }
  return { info, slug: item.model == null ? void 0 : identifier(item.model) };
}
async function catalog(server) {
  const entries = [];
  const visited = /* @__PURE__ */ new Set();
  let cursor;
  do {
    const result = await server.request("model/list", { limit: 100, includeHidden: false, cursor });
    if (!Array.isArray(result.data)) throw new Error("Invalid Codex catalog.");
    for (const entry of result.data) {
      const item = fields(entry);
      if (!item.hidden) entries.push(catalogEntry(item));
    }
    cursor = result.nextCursor ? identifier(result.nextCursor) : void 0;
    if (cursor) {
      if (visited.has(cursor)) throw new Error("Invalid Codex pagination.");
      visited.add(cursor);
    }
  } while (cursor);
  return entries;
}
async function requestedSelection(server, options = []) {
  if (!options.length) return;
  const [model, effort] = options;
  if (options.length > 2 || model?.configId !== "model" || typeof model.value !== "string" || effort && (effort.configId !== "thought_level" || typeof effort.value !== "string")) {
    throw new Error("Invalid Codex session options.");
  }
  const matches = (await catalog(server)).filter((entry) => entry.info.id === model.value);
  const row = matches[0];
  if (matches.length !== 1 || !row || !isSafeModelId(row.slug) || effort && !row.info.supportedEfforts?.includes(effort.value)) {
    throw new Error("Codex selection not advertised.");
  }
  return { id: row.info.id, model: row.slug, effort: effort?.value, supportedEfforts: row.info.supportedEfforts };
}
async function visibleModelId(server, slug) {
  const entries = await catalog(server);
  const matches = entries.filter((entry) => entry.slug === slug);
  const id = matches[0]?.info.id;
  if (matches.length !== 1 || !isSafeModelId(id) || entries.filter((entry) => entry.info.id === id).length !== 1) {
    throw new Error("Codex did not confirm a unique visible model.");
  }
  return id;
}
function confirmedConfig(model, effort) {
  const options = [];
  for (const [id, value] of [["model", model], ["thought_level", effort]]) {
    if (value) options.push({
      type: "select",
      category: id,
      id,
      name: id,
      currentValue: value,
      options: [{ name: value, value }]
    });
  }
  return options;
}
var init_models = __esm({
  "src/codex/models.ts"() {
    "use strict";
    init_types2();
    init_rpc();
  }
});

// src/codex/index.ts
var codex_exports = {};
__export(codex_exports, {
  codexEnv: () => codexEnv,
  connectCodex: () => connectCodex,
  listCodexModels: () => listCodexModels
});
import { spawn } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
function confirmed(settings, sandbox, cwd) {
  return settings.cwd === cwd && settings.approvalsReviewer === approvals.approvalsReviewer && isDeepStrictEqual(settings.approvalPolicy, approvals.approvalPolicy) && sandbox.type === "workspaceWrite" && sandbox.networkAccess === false && sandbox.excludeTmpdirEnvVar === true && sandbox.excludeSlashTmp === true && Array.isArray(sandbox.writableRoots) && sandbox.writableRoots.every((root) => root === cwd);
}
function codexEnv(cwd, extra) {
  const { HOME, PATH, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
  return { HOME, PATH: extra?.PATH ?? PATH, USER, SHELL, LANG, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PWD: cwd };
}
async function listCodexModels(binary, path, signal) {
  signal?.throwIfAborted();
  const child = spawn(binary, ["app-server", "--stdio"], { cwd: "/", env: codexEnv("/", { PATH: path }) });
  const closed = new Promise((resolve12) => child.once("close", () => resolve12()));
  child.stderr.resume();
  const stop = () => {
    child.kill("SIGKILL");
  };
  const timer = setTimeout(stop, 1e4);
  signal?.addEventListener("abort", stop, { once: true });
  let models;
  try {
    const server = new AppServer(child);
    await server.initialize();
    models = (await catalog(server)).map((entry) => entry.info);
  } catch {
    throw new Error("Unable to list Codex models through App Server.");
  } finally {
    child.stdin.end();
    await closed;
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
  signal?.throwIfAborted();
  return models;
}
function commandText(value) {
  if (typeof value !== "string") return;
  return /^(?:\/(?:usr\/)?bin\/)?(?:ba|z|da)?sh -c '([^']+)'$/.exec(value)?.[1] ?? value;
}
function connectCodex(app, child, cwd, path, onDrift) {
  const server = new AppServer(child);
  let sessionId;
  let selection2;
  const supported = (value) => isSafeEffort(value) && (!selection2 || selection2.supportedEfforts?.includes(value));
  let model;
  let effort;
  let drifted = false;
  let turn;
  server.onNotification = (method, params) => {
    if (sessionId && params.threadId === sessionId && !drifted) {
      const settings = method === "thread/settings/updated" ? fields(params.threadSettings ?? {}) : void 0;
      if (method === "model/rerouted" && turn?.owns(params.turnId) || settings && (!confirmed(settings, fields(settings.sandboxPolicy ?? {}), cwd) || model !== void 0 && settings.model !== model || settings.effort != null && !supported(settings.effort) || effort !== void 0 && settings.effort !== effort)) {
        drifted = true;
        turn?.interrupt();
        onDrift();
        return;
      }
    }
    turn?.notify(method, params);
  };
  server.onDisconnect = () => turn?.fail();
  server.onRequest = async (method, params) => {
    const kind = method === "item/commandExecution/requestApproval" ? "execute" : method === "item/fileChange/requestApproval" ? "edit" : "other";
    turn?.refuse(params, kind, "bridge");
    if (kind !== "other") {
      const cancel = Array.isArray(params.availableDecisions) && params.availableDecisions.includes("cancel");
      return { decision: cancel ? "cancel" : "decline" };
    }
    if (method === "item/permissions/requestApproval") {
      return { permissions: {}, scope: "turn" };
    }
    if (method === "mcpServer/elicitation/request") return { action: "decline", content: null, _meta: null };
    if (method === "applyPatchApproval" || method === "execCommandApproval") return { decision: "abort" };
    throw new Error("Unsupported Codex request.");
  };
  const open = async (dir, initial, threadId) => {
    if (dir !== cwd || sessionId) throw new Error("Wrong workspace or session.");
    selection2 = await requestedSelection(server, initial);
    const reply = await server.request(threadId ? "thread/resume" : "thread/start", {
      model: selection2?.model,
      cwd,
      ...approvals,
      sandbox: "workspace-write",
      threadId,
      ...threadId && { excludeTurns: true },
      config: {
        model_reasoning_effort: selection2?.effort,
        // Shell startup can replace inherited PATH. Rebind the current turn's
        // guard even when a resumed thread points at an expired shim directory.
        allow_login_shell: false,
        shell_environment_policy: { set: { PATH: path } },
        sandbox_workspace_write: {
          network_access: false,
          exclude_tmpdir_env_var: true,
          exclude_slash_tmp: true,
          writable_roots: []
        }
      }
    });
    const thread = fields(reply.thread);
    const sandbox = fields(reply.sandbox);
    if (thread.cwd !== cwd || threadId && thread.id !== threadId || !confirmed(reply, sandbox, cwd)) {
      throw new Error("Codex did not confirm the requested safeguards.");
    }
    model = reply.model == null ? void 0 : identifier(reply.model);
    effort = reply.reasoningEffort == null ? void 0 : identifier(reply.reasoningEffort);
    if (model !== void 0 && !isSafeModelId(model) || effort !== void 0 && !supported(effort) || selection2 && (model !== selection2.model || selection2.effort !== void 0 && effort !== selection2.effort)) {
      throw new Error("Codex did not confirm the requested selection.");
    }
    sessionId = identifier(thread.id);
    const visibleId = selection2?.id ?? (model && await visibleModelId(server, model));
    return { sessionId, configOptions: confirmedConfig(visibleId, effort) };
  };
  const bridge = new AgentApp().onRequest("initialize", async () => {
    await server.initialize({ experimentalApi: true, requestAttestation: false });
    return { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { options: {}, resume: {}, close: {} } } };
  }).onRequest("session/options", () => ({})).onRequest("session/new", ({ params }) => open(params.cwd, params.configOptions)).onRequest("session/resume", async ({ params }) => {
    const { configOptions } = await open(params.cwd, params.configOptions, identifier(params.sessionId));
    return { configOptions };
  }).onRequest("session/prompt", async ({ params, client }) => {
    const block = params.prompt[0];
    if (drifted || !sessionId || sessionId !== params.sessionId || turn || params.prompt.length !== 1 || block?.type !== "text") {
      throw new Error("Unsupported prompt or session.");
    }
    turn = new Turn(server, client, sessionId, cwd);
    try {
      return await turn.start(block.text, selection2);
    } finally {
      turn = void 0;
    }
  }).onNotification("session/cancel", ({ params }) => {
    if (sessionId === params.sessionId) turn?.interrupt();
  }).onRequest("session/close", async ({ params }) => {
    if (!sessionId || sessionId !== params.sessionId || turn) throw new Error("Invalid session.");
    const { status } = await server.request("thread/unsubscribe", { threadId: sessionId });
    if (status !== "unsubscribed") throw new Error("Unable to confirm thread unsubscribe.");
    sessionId = void 0;
    return {};
  });
  return app.connect(bridge);
}
var approvals, AnswerBoundary, MAX_EARLY_NOTIFICATIONS, Turn;
var init_codex = __esm({
  "src/codex/index.ts"() {
    "use strict";
    init_acp2();
    init_types2();
    init_models();
    init_rpc();
    approvals = {
      approvalPolicy: {
        granular: {
          sandbox_approval: false,
          rules: false,
          request_permissions: false,
          skill_approval: false,
          mcp_elicitations: false
        }
      },
      approvalsReviewer: "user"
    };
    AnswerBoundary = class {
      seen = /* @__PURE__ */ new Set();
      current;
      text = "";
      length = 0;
      offset;
      ambiguous = false;
      delta(id, text2) {
        if (this.ambiguous) return;
        if (typeof id !== "string" || !id || this.seen.has(id) || this.offset !== void 0 || this.current !== void 0 && this.current !== id) {
          this.ambiguous = true;
          return;
        }
        this.current = id;
        this.text += text2;
      }
      completed(item) {
        if (this.ambiguous) return;
        if (!this.current || item.id !== this.current || !this.text || item.text !== this.text || item.delivery != null || item.phase !== "commentary" && item.phase !== "final_answer") {
          this.ambiguous = true;
          return;
        }
        if (item.phase === "final_answer") this.offset = this.length;
        this.length += this.text.length;
        this.seen.add(this.current);
        this.current = void 0;
        this.text = "";
      }
      metadata() {
        if (!this.ambiguous && this.offset) return { "factory/codexFinal": { offset: this.offset, length: this.length } };
      }
    };
    MAX_EARLY_NOTIFICATIONS = 256;
    Turn = class {
      constructor(server, client, sessionId, cwd) {
        this.server = server;
        this.client = client;
        this.sessionId = sessionId;
        this.cwd = cwd;
      }
      server;
      client;
      sessionId;
      cwd;
      answer = new AnswerBoundary();
      id;
      early = [];
      cancelled = false;
      finished = false;
      denied = /* @__PURE__ */ new Set();
      updates = Promise.resolve();
      resolve;
      reject;
      result = new Promise((resolve12, reject) => {
        this.resolve = resolve12;
        this.reject = reject;
      });
      start(text2, selection2) {
        void this.server.request("turn/start", {
          threadId: this.sessionId,
          input: [{ type: "text", text: text2 }],
          cwd: this.cwd,
          model: selection2?.model,
          effort: selection2?.effort,
          ...approvals,
          sandboxPolicy: {
            type: "workspaceWrite",
            writableRoots: [this.cwd],
            networkAccess: false,
            excludeTmpdirEnvVar: true,
            excludeSlashTmp: true
          }
        }).then((reply) => {
          this.id = identifier(fields(reply.turn).id);
          const queued = this.early;
          this.early = [];
          for (const frame of queued) this.notify(frame.method, frame.params);
          if (this.cancelled) this.sendInterrupt();
        }).catch(() => this.fail());
        return this.result;
      }
      fail() {
        this.finished = true;
        this.reject(new Error("Codex turn failed."));
      }
      owns(turnId) {
        return !this.finished && (this.id === void 0 || turnId === this.id);
      }
      interrupt() {
        if (this.cancelled) return;
        this.cancelled = true;
        this.sendInterrupt();
      }
      sendInterrupt() {
        if (!this.id || this.finished) return;
        void this.server.request("turn/interrupt", { threadId: this.sessionId, turnId: this.id }).catch(() => this.fail());
      }
      update(update) {
        this.updates = this.updates.then(() => this.client.notify("session/update", {
          sessionId: this.sessionId,
          update
        })).catch(() => this.fail());
      }
      notify(method, params) {
        if (this.finished || params.threadId !== this.sessionId) return;
        if (!this.id) {
          if (this.early.length < MAX_EARLY_NOTIFICATIONS) this.early.push({ method, params });
          return;
        }
        if (method === "turn/completed") {
          const turn = fields(params.turn);
          if (turn.id !== this.id) return;
          this.finished = true;
          void this.updates.then(() => {
            if (turn.status !== "completed" && turn.status !== "interrupted") return this.fail();
            this.resolve(turn.status === "completed" ? { stopReason: "end_turn", _meta: this.answer.metadata() } : { stopReason: "cancelled" });
          });
          return;
        }
        if (params.turnId !== this.id || this.cancelled) return;
        if (method === "item/agentMessage/delta" && typeof params.delta === "string") {
          this.answer.delta(params.itemId, params.delta);
          this.update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: params.delta } });
        }
        if (method !== "item/started" && method !== "item/completed") return;
        const item = fields(params.item);
        if (method === "item/completed" && item.type === "agentMessage") this.answer.completed(item);
        const kind = item.type === "commandExecution" ? "execute" : item.type === "fileChange" ? "edit" : "other";
        if (kind === "other") {
          if (method !== "item/completed") return;
          if (item.status === "declined") return this.refuse({ ...params, itemId: item.id }, kind, "provider");
          if (item.status === "failed" || item.status === "interrupted" || item.success === false || item.error != null) {
            this.update({ sessionUpdate: "tool_call_update", toolCallId: identifier(item.id), kind, status: "failed" });
          }
          return;
        }
        const toolCallId = identifier(item.id);
        if (method === "item/started") {
          this.update({
            sessionUpdate: "tool_call",
            toolCallId,
            kind,
            title: kind === "execute" ? "Run command" : "Edit file",
            status: "pending",
            rawInput: kind === "execute" ? { command: commandText(item.command) } : void 0
          });
        } else {
          if (item.status === "declined") return this.refuse({ ...params, itemId: toolCallId }, kind, "provider");
          const ok = item.status === "completed" && (kind !== "execute" || item.exitCode === 0);
          this.update({ sessionUpdate: "tool_call_update", toolCallId, kind, status: ok ? "completed" : "failed" });
        }
      }
      refuse(params, kind, source) {
        if (this.finished || this.cancelled || !this.id || params.turnId != null && params.turnId !== this.id || params.threadId != null && params.threadId !== this.sessionId) return;
        const toolCallId = typeof params.itemId === "string" && params.itemId ? params.itemId : `restricted-${this.denied.size}`;
        if (this.denied.has(toolCallId)) return;
        this.denied.add(toolCallId);
        this.update({
          sessionUpdate: "tool_call_update",
          toolCallId,
          kind,
          status: "failed",
          _meta: source === "bridge" ? { "factory/denied": true } : { "factory/providerDeclined": true }
        });
      }
    };
  }
});

// src/adapters/codex.ts
var CodexAdapter;
var init_codex2 = __esm({
  "src/adapters/codex.ts"() {
    "use strict";
    init_versions();
    CodexAdapter = class {
      id = "codex";
      displayName = "Codex";
      agentLabel = "[Codex]";
      // ACP terminates at the project bridge. Only the final hop uses App Server JSON-RPC.
      protocol = "acp";
      launch = { command: "codex", args: ["app-server", "--stdio"] };
      binary;
      defaultTimeoutSeconds;
      killGraceMs;
      constructor(options = {}) {
        this.binary = options.binaryPath ?? this.launch.command;
        this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
        this.killGraceMs = options.killGraceMs ?? 1500;
      }
      checkAvailability(options) {
        return checkCliAvailability(this, options);
      }
      async listModels(availability, signal) {
        const { binary, path } = await modelLauncher(this, availability, signal);
        const { listCodexModels: listCodexModels2 } = await Promise.resolve().then(() => (init_codex(), codex_exports));
        return listCodexModels2(binary, path, signal);
      }
    };
  }
});

// src/adapters/grok.ts
import { execFile as execFile4 } from "node:child_process";
import { promisify as promisify3 } from "node:util";
function parseGrokModelsOutput(output) {
  const models = [];
  const lines = output.replace(ANSI_ESCAPE2, "").split(/\r?\n/);
  const heading = lines.findIndex((line) => line.trim() === "Available models:");
  if (heading < 0) return models;
  for (const line of lines.slice(heading + 1)) {
    const id = /^\s*[*-]\s+(grok-[\w.-]+)(?:\s|$)/.exec(line)?.[1];
    if (id) models.push({ id, displayName: id, provider: "grok" });
  }
  return models;
}
var exec2, ANSI_ESCAPE2, GrokAdapter;
var init_grok = __esm({
  "src/adapters/grok.ts"() {
    "use strict";
    init_versions();
    init_worker_env();
    exec2 = promisify3(execFile4);
    ANSI_ESCAPE2 = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;
    GrokAdapter = class {
      id = "grok";
      displayName = "Grok Build CLI";
      agentLabel = "[Grok]";
      protocol = "acp";
      launch = { command: "grok", args: ["--no-auto-update", "agent", "stdio"] };
      binary;
      defaultTimeoutSeconds;
      killGraceMs;
      constructor(options = {}) {
        this.binary = options.binaryPath ?? this.launch.command;
        this.defaultTimeoutSeconds = options.defaultTimeoutSeconds ?? 600;
        this.killGraceMs = options.killGraceMs ?? 1500;
      }
      checkAvailability(options) {
        return checkCliAvailability(this, options);
      }
      async listModels(availability, signal) {
        const { binary, path } = await modelLauncher(this, availability, signal);
        try {
          const { stdout, stderr } = await exec2(binary, ["--no-auto-update", "models"], {
            cwd: "/",
            env: vettedEnv(this.id, "/", { PATH: path }),
            signal,
            timeout: 3e4,
            killSignal: "SIGKILL",
            maxBuffer: 128 * 1024
          });
          const models = parseGrokModelsOutput(`${stdout}
${stderr}`);
          if (models.length) return models;
        } catch (error2) {
          const { stdout, stderr } = error2;
          if (/authenticat|log ?in|sign ?in/i.test(`${stdout} ${stderr}`)) {
            throw new Error("Grok Build CLI requires an authorized local account.");
          }
        }
        throw new Error("Unable to list models with `grok --no-auto-update models`.");
      }
    };
  }
});

// src/acp/antigravity-input.ts
import { createHash } from "node:crypto";
import { closeSync, constants as constants4, fstatSync, lstatSync, openSync, readSync } from "node:fs";
import { isAbsolute as isAbsolute4, join as join4, relative, resolve as resolve3, sep as sep2 } from "node:path";
function fields2(input, allowed) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const proto = Object.getPrototypeOf(input);
  return (proto === Object.prototype || proto === null) && Reflect.ownKeys(input).every((key) => typeof key === "string" && allowed.includes(key));
}
function integer2(value, min = 0) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min;
}
function text(value) {
  return typeof value === "string" && !/(?![\r\n\t])[\p{Cc}\p{Cs}]/u.test(value);
}
function dense(value, min, max) {
  if (!Array.isArray(value) || value.length < min || value.length > max) return false;
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) return false;
  }
  return true;
}
function validDiffItem(diff, path) {
  return fields2(diff, diffKeys) && diff.type === "diff" && diff.path === path && diff._meta == null && text(diff.oldText) && text(diff.newText);
}
function locationItemCheck(loc, path) {
  if (!fields2(loc, ["path", "line"])) return "unrecognized_location_shape";
  if (loc.path !== path) return "unrecognized_location_path";
  const { line } = loc;
  if (Object.hasOwn(loc, "line") && line !== null && !(typeof line === "number" && Number.isInteger(line) && line >= 1 && line <= 4294967295)) {
    return "unrecognized_location_line";
  }
  return;
}
function checkPreviewFields(stream) {
  return { ...stream, readable: stream.readable.pipeThrough(new TransformStream({
    transform(message, controller) {
      if ("method" in message && message.method === "session/request_permission") {
        const call = message.params?.toolCall;
        const raw = call?.rawInput;
        if (call?.kind === "edit" && raw && typeof raw === "object" && !Array.isArray(raw) && "Path" in raw && typeof raw.Path === "string") {
          if ("Replacement" in raw && !("Edits" in raw)) {
            const failure = replacementPreviewCheck(call, raw.Path);
            if (failure) invalidPreviews.set(raw, failure);
          }
          if ("Edits" in raw && !("Replacement" in raw) && !("Target" in raw)) {
            const expected = Array.isArray(raw.Edits) ? raw.Edits.length : -1;
            const previewFailure = multiPreviewCheck(call, raw.Path, expected);
            if (previewFailure) invalidPreviews.set(raw, previewFailure);
            const locationFailure = multiLocationCheck(call, raw.Path);
            if (locationFailure) invalidLocations.set(raw, locationFailure);
          }
        }
      }
      controller.enqueue(message);
    }
  })) };
}
function replacementPreviewCheck(call, path) {
  const remembered = invalidPreviews.get(call.rawInput);
  if (remembered) return remembered;
  const { content } = call;
  if (content == null) return;
  if (!Array.isArray(content)) return "unrecognized_preview";
  if (!content.length) return;
  if (call._meta != null) return "unrecognized_metadata";
  if (call.rawOutput != null) return "unrecognized_output";
  const [diff] = content;
  if (content.length !== 1 || !validDiffItem(diff, path)) return "unrecognized_preview";
  return;
}
function multiPreviewCheck(call, path, expectedCount) {
  const remembered = invalidPreviews.get(call.rawInput);
  if (remembered) return remembered;
  if (expectedCount < minMultiHunks || expectedCount > maxMultiHunks) return "unrecognized_preview";
  if (call._meta != null) return "unrecognized_metadata";
  if (call.rawOutput != null) return "unrecognized_output";
  if (!dense(call.content, expectedCount, expectedCount)) return "unrecognized_preview";
  if (!call.content.every((diff) => validDiffItem(diff, path))) return "unrecognized_preview";
  return;
}
function multiLocationCheck(call, path) {
  const remembered = invalidLocations.get(call.rawInput);
  if (remembered) return remembered;
  if (call.locations == null) return "unrecognized_location_count";
  if (!Array.isArray(call.locations)) return "unrecognized_location_shape";
  if (call.locations.length !== 1) return "unrecognized_location_count";
  if (!Object.hasOwn(call.locations, 0)) return "unrecognized_location_shape";
  return locationItemCheck(call.locations[0], path);
}
function nativeEdit(call) {
  const raw = call.rawInput;
  if (call.kind !== "edit" || !fields2(raw, ["Path", "Target", "Replacement", "Edits", "Content", "Overwrite"]) || !Object.hasOwn(raw, "Path") || typeof raw.Path !== "string" || !raw.Path.trim()) return;
  if (fields2(raw, ["Path", "Target", "Replacement"]) && Object.hasOwn(raw, "Target") && Object.hasOwn(raw, "Replacement") && text(raw.Target) && raw.Target && text(raw.Replacement)) {
    return { path: raw.Path, create: false, replace: true };
  }
  if (fields2(raw, ["Path", "Edits"]) && Object.hasOwn(raw, "Edits") && isAbsolute4(raw.Path) && dense(raw.Edits, minMultiHunks, maxMultiHunks)) {
    const edits = [];
    for (const item of raw.Edits) {
      if (!fields2(item, ["Target", "Replacement"]) || !Object.hasOwn(item, "Target") || !Object.hasOwn(item, "Replacement") || !text(item.Target) || !item.Target.length || !text(item.Replacement)) {
        return;
      }
      edits.push({ target: item.Target, replacement: item.Replacement });
    }
    return { path: raw.Path, create: false, replace: true, edits };
  }
  if (!fields2(raw, ["Path", "Content", "Overwrite"]) || !Object.hasOwn(raw, "Content") || Object.hasOwn(raw, "Overwrite") && typeof raw.Overwrite !== "boolean" || !text(raw.Content)) return;
  if (call.content?.length) {
    const [diff] = call.content;
    if (call.content.length !== 1 || diff?.type !== "diff" || diff.path !== raw.Path || diff._meta != null || diff.newText !== raw.Content || diff.oldText != null && !text(diff.oldText)) return;
  }
  return { path: raw.Path, create: true, replace: raw.Overwrite === true };
}
function readValidatedFile(cwd, path) {
  if (!isAbsolute4(path) || resolve3(cwd, path) !== path) return;
  let fd;
  try {
    fd = openSync(path, constants4.O_RDONLY | (constants4.O_NOFOLLOW ?? 0) | (constants4.O_NONBLOCK ?? 0));
    const stat2 = fstatSync(fd, { bigint: true });
    if (!stat2.isFile() || stat2.nlink !== 1n || stat2.size > BigInt(maxMultiFileBytes)) return;
    const entry = lstatSync(path, { bigint: true });
    if (!entry.isFile() || entry.dev !== stat2.dev || entry.ino !== stat2.ino || entry.nlink !== 1n) return;
    const size = Number(stat2.size);
    const buf = Buffer.allocUnsafe(size);
    let offset = 0;
    while (offset < size) {
      const read = readSync(fd, buf, offset, size - offset, null);
      if (read <= 0) return;
      offset += read;
    }
    const probe = Buffer.allocUnsafe(1);
    if (readSync(fd, probe, 0, 1, null) !== 0) return;
    const fileText = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    const digest3 = createHash("sha256").update(buf).digest("hex");
    return { fileText, identity: `file:${stat2.dev}:${stat2.ino}:${digest3}` };
  } catch {
    return;
  } finally {
    if (fd !== void 0) {
      try {
        closeSync(fd);
      } catch {
      }
    }
  }
}
function matchesChunkDiff(diff, chunk, span, allSpans, fileText) {
  if (diff.oldText === chunk.target && diff.newText === chunk.replacement) return true;
  if (diff.oldText === fileText) {
    if (chunk.target === chunk.replacement) return false;
    return diff.newText.length === fileText.length - chunk.target.length + chunk.replacement.length && diff.newText.startsWith(fileText.slice(0, span.start)) && diff.newText.endsWith(fileText.slice(span.end)) && diff.newText.slice(span.start, span.start + chunk.replacement.length) === chunk.replacement;
  }
  if (!diff.oldText.length) return false;
  const start = fileText.indexOf(diff.oldText);
  if (start < 0 || fileText.indexOf(diff.oldText, start + 1) !== -1) return false;
  const end = start + diff.oldText.length;
  if (start > span.start || end < span.end) return false;
  if (chunk.target === chunk.replacement && allSpans.some((other) => other !== span && start <= other.start && end >= other.end)) {
    return false;
  }
  const relStart = span.start - start;
  const relEnd = span.end - start;
  return diff.newText === diff.oldText.slice(0, relStart) + chunk.replacement + diff.oldText.slice(relEnd);
}
function verifyMultiCorrespondence(fileText, edits, content) {
  if (!Array.isArray(content) || content.length !== edits.length) return false;
  const diffs = [];
  for (let i = 0; i < content.length; i++) {
    if (!Object.hasOwn(content, i)) return false;
    const item = content[i];
    if (!item || typeof item !== "object" || item.type !== "diff" || typeof item.oldText !== "string" || typeof item.newText !== "string") return false;
    diffs.push({ oldText: item.oldText, newText: item.newText });
  }
  const spans = [];
  for (const chunk of edits) {
    const start = fileText.indexOf(chunk.target);
    if (start < 0 || fileText.indexOf(chunk.target, start + 1) !== -1) return false;
    spans.push({ start, end: start + chunk.target.length });
  }
  const entries = edits.map((chunk, i) => ({ chunk, span: spans[i] }));
  const byOffset = [...entries].sort((a, b) => a.span.start - b.span.start);
  for (let i = 1; i < byOffset.length; i++) {
    if (byOffset[i - 1].span.end > byOffset[i].span.start) return false;
  }
  const matchesOrder = (ordered) => ordered.every((entry, i) => matchesChunkDiff(diffs[i], entry.chunk, entry.span, spans, fileText));
  return matchesOrder(entries) || matchesOrder(byOffset);
}
function editIdentity(cwd, edit, call) {
  if (edit.edits) {
    const loaded = readValidatedFile(cwd, edit.path);
    if (!loaded || !verifyMultiCorrespondence(loaded.fileText, edit.edits, call?.content)) return;
    return loaded.identity;
  }
  const root = resolve3(cwd);
  const path = resolve3(root, edit.path);
  try {
    const file = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (file) return edit.replace && file.isFile() && file.nlink === 1n ? `file:${file.dev}:${file.ino}` : void 0;
    if (!edit.create) return;
    if (!isAbsolute4(cwd) || edit.path.split(/[\\/]/).includes("..")) return;
    const rel = relative(root, path);
    if (!rel || rel === ".." || rel.startsWith(`..${sep2}`) || isAbsolute4(rel)) return;
    const rootStat = lstatSync(root, { bigint: true });
    if (!rootStat.isDirectory()) return;
    const ancestors = [`${rootStat.dev}:${rootStat.ino}`];
    const parentSegments = rel.split(sep2).slice(0, -1);
    const missing2 = [];
    let current2 = root;
    for (const segment of parentSegments) {
      current2 = join4(current2, segment);
      const entry = lstatSync(current2, { bigint: true, throwIfNoEntry: false });
      if (missing2.length) {
        if (entry !== void 0) return;
        missing2.push(segment);
        continue;
      }
      if (entry === void 0) {
        missing2.push(segment);
        continue;
      }
      if (!entry.isDirectory()) return;
      ancestors.push(`${entry.dev}:${entry.ino}`);
    }
    if (lstatSync(path, { bigint: true, throwIfNoEntry: false }) !== void 0) return;
    const chain = ancestors.join("/");
    return missing2.length ? `new:${chain}:missing:${JSON.stringify(missing2)}` : `new:${chain}`;
  } catch {
    return;
  }
}
function nativeInput(call) {
  const raw = call.rawInput;
  if (call.kind === "execute" && fields2(raw, [
    "CommandLine",
    "Cwd",
    "WaitMsBeforeAsync",
    "toolSummary",
    "IsDaemon",
    "BypassSandbox",
    "NotificationTimeoutSeconds"
  ]) && typeof raw.CommandLine === "string" && typeof raw.toolSummary === "string" && (!("WaitMsBeforeAsync" in raw) || integer2(raw.WaitMsBeforeAsync)) && (!("NotificationTimeoutSeconds" in raw) || integer2(raw.NotificationTimeoutSeconds)) && (!("IsDaemon" in raw) || raw.IsDaemon === false) && (!("BypassSandbox" in raw) || raw.BypassSandbox === false) && !call.content?.length && call.rawOutput == null && call._meta == null) {
    return { CommandLine: raw.CommandLine, Cwd: raw.Cwd };
  }
  if (call.kind === "read" && fields2(raw, ["Path", "StartLine", "EndLine", "ByteOffset"]) && typeof raw.Path === "string" && (!("ByteOffset" in raw) || integer2(raw.ByteOffset)) && (!("StartLine" in raw) || integer2(raw.StartLine, 1)) && (!("EndLine" in raw) || integer2(raw.EndLine, Number(raw.StartLine ?? 1)))) {
    return { AbsolutePath: raw.Path };
  }
  return raw;
}
var minMultiHunks, maxMultiHunks, maxMultiFileBytes, diffKeys, invalidPreviews, invalidLocations;
var init_antigravity_input = __esm({
  "src/acp/antigravity-input.ts"() {
    "use strict";
    minMultiHunks = 2;
    maxMultiHunks = 64;
    maxMultiFileBytes = 2 * 1024 * 1024;
    diffKeys = ["type", "path", "oldText", "newText", "_meta"];
    invalidPreviews = /* @__PURE__ */ new WeakMap();
    invalidLocations = /* @__PURE__ */ new WeakMap();
  }
});

// src/git-guard/policy.ts
function isAllowedGitCommand(subcommand, args, blocked) {
  const first = args[0];
  switch (subcommand) {
    case "branch":
    case "tag": {
      let listing = false;
      for (const arg of args) {
        if (arg === "--list" || arg === "-l" || /^--(?:no-)?(?:contains|merged)(?:=|$)/.test(arg) || /^--points-at(?:=|$)/.test(arg)) {
          listing = true;
        } else if (/^--(?:format|sort|color|column|abbrev)=/.test(arg) || /^(?:--(?:no-)?(?:color|column|abbrev)|--ignore-case|--omit-empty)$/.test(arg)) {
          continue;
        } else if (subcommand === "branch" && /^(?:-[arv]+|--(?:all|remotes|verbose|show-current))$/.test(arg)) {
          continue;
        } else if (arg.startsWith("-") || !listing) {
          return false;
        }
      }
      return true;
    }
    case "symbolic-ref":
      return args.filter((arg) => !arg.startsWith("-")).length === 1 && args.every((arg) => !arg.startsWith("-") || /^(?:-q|--quiet|--short|--no-recurse|--recurse)$/.test(arg));
    case "config": {
      const query = args.filter((arg) => !/^--(?:global|local|system|worktree|show-origin|show-scope|includes|null)$/.test(arg));
      const op = query[0] ?? "";
      if (query.some((arg) => /^--(?:add|replace-all|unset|unset-all|rename-section|remove-section|edit)$/.test(arg))) return false;
      return /^(?:get|list|-l|--list|--get(?:-all|-regexp|-urlmatch)?)$/.test(op) || query.length === 1 && /^[a-z][a-z0-9-]*\..+/i.test(op);
    }
    case "reflog":
      return !args.length || ["show", "list", "exists"].includes(first);
    case "stash":
      return first === "list" || first === "show";
    case "worktree":
      return first === "list";
    case "remote":
      return !args.length || first === "show" || first === "get-url" || args.length === 1 && (first === "-v" || first === "--verbose");
    case "notes":
      return !args.length || first === "list" || first === "show" || first === "get-ref";
    case "replace":
      return !args.length || first === "--list" || first === "-l";
  }
  return !blocked.has(subcommand) && [
    "add",
    "annotate",
    "apply",
    "archive",
    "blame",
    "cat-file",
    "check-attr",
    "check-ignore",
    "check-mailmap",
    "check-ref-format",
    "cherry",
    "clean",
    "count-objects",
    "describe",
    "diff",
    "diff-files",
    "diff-index",
    "diff-tree",
    "difftool",
    "for-each-ref",
    "format-patch",
    "fsck",
    "grep",
    "hash-object",
    "help",
    "interpret-trailers",
    "log",
    "ls-files",
    "ls-remote",
    "ls-tree",
    "merge-base",
    "merge-tree",
    "mv",
    "name-rev",
    "patch-id",
    "range-diff",
    "restore",
    "rev-list",
    "rev-parse",
    "rm",
    "shortlog",
    "show",
    "show-branch",
    "show-ref",
    "status",
    "var",
    "verify-commit",
    "verify-tag",
    "version",
    "whatchanged"
  ].includes(subcommand);
}
function parseConfigEntry(raw) {
  const eqIdx = raw.indexOf("=");
  if (eqIdx === -1) {
    return { key: raw.trim().toLowerCase(), value: "true" };
  }
  return {
    key: raw.slice(0, eqIdx).trim().toLowerCase(),
    value: raw.slice(eqIdx + 1)
  };
}
function aliasValueInvokesBlockedCommand(aliasValue, blockedSet) {
  const trimmed = aliasValue.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("!")) {
    const shellBody = trimmed.slice(1);
    for (const cmd of blockedSet) {
      const escaped = cmd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`\\bgit\\b[^\\n;|&]*\\b${escaped}\\b`, "i");
      if (re.test(shellBody)) {
        return cmd;
      }
    }
    return null;
  }
  const firstWord = trimmed.split(/\s+/)[0]?.toLowerCase();
  if (firstWord && blockedSet.has(firstWord)) {
    return firstWord;
  }
  return null;
}
function parseGitSubcommand(argv, blockedSubcommands = BLOCKED_GIT_SUBCOMMAND_SET) {
  const globalFlags = [];
  const configOverrides = [];
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--") {
      return {
        subcommand: null,
        subcommandIndex: -1,
        globalFlags,
        configOverrides,
        isBlocked: false
      };
    }
    if (!arg.startsWith("-") || arg === "-") {
      const subcommand = arg.toLowerCase();
      for (const entry of configOverrides) {
        if (entry.key === `alias.${subcommand}`) {
          const target = aliasValueInvokesBlockedCommand(
            entry.value,
            blockedSubcommands
          );
          if (target) {
            return {
              subcommand,
              subcommandIndex: i,
              globalFlags,
              configOverrides,
              isBlocked: true,
              blockedTarget: target,
              reason: `Blocked git alias '${subcommand}' targeting '${target}': third-party harnesses run edit-only; leave changes in the working tree for Droid to review and commit.`
            };
          }
        }
      }
      if (!isAllowedGitCommand(subcommand, argv.slice(i + 1), blockedSubcommands)) {
        return {
          subcommand,
          subcommandIndex: i,
          globalFlags,
          configOverrides,
          isBlocked: true,
          blockedTarget: subcommand,
          reason: `Blocked git ${subcommand}: third-party harnesses run edit-only; leave changes in the working tree for Droid to review and commit.`
        };
      }
      return {
        subcommand,
        subcommandIndex: i,
        globalFlags,
        configOverrides,
        isBlocked: false
      };
    }
    if (arg.startsWith("-C") && arg.length > 2) {
      globalFlags.push(arg);
      i += 1;
      continue;
    }
    if (arg.startsWith("-c") && arg.length > 2) {
      globalFlags.push(arg);
      configOverrides.push(parseConfigEntry(arg.slice(2)));
      i += 1;
      continue;
    }
    const eqIndex = arg.indexOf("=");
    if (eqIndex !== -1) {
      const flagName = arg.slice(0, eqIndex);
      const flagValue = arg.slice(eqIndex + 1);
      globalFlags.push(arg);
      if (flagName === "--config-env") {
        configOverrides.push(parseConfigEntry(flagValue));
      }
      i += 1;
      continue;
    }
    if (GIT_GLOBAL_FLAGS_WITH_VALUE_SET.has(arg)) {
      globalFlags.push(arg);
      const nextValue = argv[i + 1];
      if (nextValue !== void 0) {
        globalFlags.push(nextValue);
        if (arg === "-c" || arg === "--config-env") {
          configOverrides.push(parseConfigEntry(nextValue));
        }
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    globalFlags.push(arg);
    i += 1;
  }
  return {
    subcommand: null,
    subcommandIndex: -1,
    globalFlags,
    configOverrides,
    isBlocked: false
  };
}
function findForbiddenAttribution(text2) {
  if (!text2) return [];
  const findings = [];
  const lines = text2.split(/\r?\n/);
  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    if (line === ALLOWED_DROID_TRAILER) {
      return;
    }
    const emailMatch = FORBIDDEN_EMAIL_RE.exec(line);
    const reference = emailMatch ?? HARNESS_NAME_RE.exec(line);
    if (reference) {
      findings.push({
        kind: TRAILER_LINE_RE.test(line) ? "trailer" : emailMatch ? "email" : "phrase",
        match: reference[0],
        line: line.trim(),
        lineNumber,
        reason: `Forbidden third-party harness reference '${reference[0]}'`
      });
    }
  });
  return findings;
}
function stripHeredocBodies(command, bodies) {
  const lines = command.split(/\r?\n/);
  const kept = [];
  let activeTerminator = null;
  let stripLeadingTabs = false;
  for (const line of lines) {
    if (activeTerminator !== null) {
      const candidate = stripLeadingTabs ? line.replace(/^\t+/, "") : line;
      if (candidate === activeTerminator) {
        activeTerminator = null;
        stripLeadingTabs = false;
      } else {
        bodies.push(line);
      }
      continue;
    }
    kept.push(line);
    const heredocMatch = /<<(-?)\s*(?:'([^']+)'|"([^"]+)"|\\?([A-Za-z0-9_.-]+))/.exec(
      line.replace(/<<</g, "")
    );
    if (heredocMatch) {
      stripLeadingTabs = heredocMatch[1] === "-";
      activeTerminator = heredocMatch[2] ?? heredocMatch[3] ?? heredocMatch[4] ?? null;
    }
  }
  return kept.join("\n");
}
function splitShellSegments(script) {
  const segments = [];
  let currentTokens = [];
  let currentToken = "";
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  const pushToken = () => {
    if (currentToken.length > 0) {
      currentTokens.push(currentToken);
      currentToken = "";
    }
  };
  const pushSegment = () => {
    pushToken();
    if (currentTokens.length > 0) {
      segments.push(currentTokens);
      currentTokens = [];
    }
  };
  for (let i = 0; i < script.length; i += 1) {
    const ch = script[i];
    const next = script[i + 1];
    if (escaped) {
      currentToken += ch;
      escaped = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        currentToken += ch;
      }
      continue;
    }
    if (inDouble) {
      if (ch === "\\" && next !== void 0 && /["\\$`\n]/.test(next)) {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      } else {
        currentToken += ch;
      }
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "\n" || ch === ";") {
      pushSegment();
      continue;
    }
    if (ch === "&" && next === "&" || ch === "|" && next === "|") {
      pushSegment();
      i += 1;
      continue;
    }
    if (ch === "|") {
      pushSegment();
      continue;
    }
    if (/\s/.test(ch)) {
      pushToken();
      continue;
    }
    currentToken += ch;
  }
  pushSegment();
  return segments;
}
function isEnvAssignment(token) {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(token);
  return match ? match[1] : null;
}
function isGitBinaryToken(token) {
  return token === "git" || token.endsWith("/git");
}
function isFalseBooleanValue(val) {
  const lower = val.trim().toLowerCase();
  return lower === "false" || lower === "0" || lower === "no" || lower === "off";
}
function validateDroidCommitCommand(command) {
  const messageParts = [];
  const stripped = stripHeredocBodies(command, messageParts);
  const segments = splitShellSegments(stripped);
  let isGitCommit = false;
  const violations = [];
  const exportedIdentityVars = /* @__PURE__ */ new Set();
  for (const rawTokens of segments) {
    if (rawTokens.length === 0) continue;
    if (rawTokens[0] === "export") {
      for (const tok of rawTokens.slice(1)) {
        const varName = isEnvAssignment(tok);
        if (varName && IDENTITY_ENV_VARS.has(varName)) {
          exportedIdentityVars.add(varName);
        }
      }
      continue;
    }
    let idx = 0;
    const inlineEnvVars = [];
    while (idx < rawTokens.length) {
      const tok = rawTokens[idx];
      const varName = isEnvAssignment(tok);
      if (varName) {
        inlineEnvVars.push(varName);
        idx += 1;
        continue;
      }
      if (tok === "env") {
        idx += 1;
        while (idx < rawTokens.length) {
          const envTok = rawTokens[idx];
          if (envTok.startsWith("-")) {
            idx += 1;
            continue;
          }
          const envVar = isEnvAssignment(envTok);
          if (envVar) {
            inlineEnvVars.push(envVar);
            idx += 1;
            continue;
          }
          break;
        }
        continue;
      }
      if (tok === "command") {
        idx += 1;
        continue;
      }
      break;
    }
    const cmdToken = rawTokens[idx];
    if (!cmdToken || !isGitBinaryToken(cmdToken)) {
      continue;
    }
    const gitArgs = rawTokens.slice(idx + 1);
    const parsed = parseGitSubcommand(gitArgs);
    if (parsed.subcommand !== "commit") {
      continue;
    }
    isGitCommit = true;
    for (const varName of [...exportedIdentityVars, ...inlineEnvVars]) {
      if (IDENTITY_ENV_VARS.has(varName)) {
        violations.push({
          code: "identity_override",
          message: `Git identity environment override '${varName}' is forbidden. Use the configured user git identity.`,
          detail: varName
        });
      }
    }
    for (const cfg of parsed.configOverrides) {
      if (IDENTITY_CONFIG_KEYS.has(cfg.key)) {
        violations.push({
          code: "identity_override",
          message: `Git config identity override '-c ${cfg.key}=...' is forbidden. Use the configured user git identity.`,
          detail: `${cfg.key}=${cfg.value}`
        });
      }
      if (cfg.key === "commit.gpgsign" && isFalseBooleanValue(cfg.value)) {
        violations.push({
          code: "signing_bypass",
          message: `Disabling commit signing via '-c ${cfg.key}=${cfg.value}' is forbidden.`,
          detail: `${cfg.key}=${cfg.value}`
        });
      }
    }
    const commitArgs = gitArgs.slice(parsed.subcommandIndex + 1);
    for (let j = 0; j < commitArgs.length; j += 1) {
      const arg = commitArgs[j];
      if (arg === "--") break;
      if (arg === "-m" || arg === "--message" || arg === "--trailer" || arg === "<<<") {
        messageParts.push(commitArgs[++j] ?? "");
        continue;
      }
      if (arg.startsWith("<<<")) {
        messageParts.push(arg.slice(3));
        continue;
      }
      if (arg.startsWith("--message=") || arg.startsWith("--trailer=")) {
        messageParts.push(arg.slice(arg.indexOf("=") + 1));
        continue;
      }
      if (arg === "--file=-" || arg === "-F-" || (arg === "-F" || arg === "--file") && commitArgs[j + 1] === "-") {
        const pipe2 = stripped.lastIndexOf("|");
        if (pipe2 >= 0) messageParts.push(stripped.slice(0, pipe2));
      }
      if (arg === "--no-gpg-sign") {
        violations.push({
          code: "signing_bypass",
          message: `Bypassing commit signing with '--no-gpg-sign' is forbidden.`,
          detail: arg
        });
        continue;
      }
      if (arg === "--no-verify") {
        violations.push({
          code: "hook_bypass",
          message: `Bypassing git hooks with '--no-verify' is forbidden.`,
          detail: arg
        });
        continue;
      }
      if (arg === "--author" || arg.startsWith("--author=")) {
        violations.push({
          code: "identity_override",
          message: `Overriding commit author with '${arg}' is forbidden. Use the configured user git identity.`,
          detail: arg
        });
        if (arg === "--author") j += 1;
        continue;
      }
      if (arg === "-n") {
        violations.push({
          code: "hook_bypass",
          message: `Bypassing git hooks with '-n' (--no-verify) is forbidden.`,
          detail: arg
        });
        continue;
      }
      if (arg.startsWith("-") && !arg.startsWith("--") && arg.length > 2) {
        const chars = arg.slice(1);
        for (let k = 0; k < chars.length; k += 1) {
          const c = chars[k];
          if (c === "n") {
            violations.push({
              code: "hook_bypass",
              message: `Bypassing git hooks with '${arg}' (-n / --no-verify) is forbidden.`,
              detail: arg
            });
            break;
          }
          if (c === "m") {
            messageParts.push(chars.slice(k + 1) || commitArgs[++j] || "");
            break;
          }
          if ("FCctuS".includes(c)) {
            break;
          }
        }
        continue;
      }
      if (COMMIT_FLAGS_WITH_VALUE.has(arg)) {
        j += 1;
      }
    }
  }
  if (!isGitCommit) {
    return { isGitCommit: false, allowed: true, violations: [] };
  }
  const attributionFindings = findForbiddenAttribution(messageParts.join("\n"));
  for (const finding of attributionFindings) {
    violations.push({
      code: "forbidden_attribution",
      message: `${finding.reason} (line ${finding.lineNumber}). Omit third-party harness names from commits.`,
      detail: finding.line
    });
  }
  return {
    isGitCommit: true,
    allowed: violations.length === 0,
    violations
  };
}
var BLOCKED_GIT_SUBCOMMANDS, BLOCKED_GIT_SUBCOMMAND_SET, GIT_GLOBAL_FLAGS_WITH_VALUE, GIT_GLOBAL_FLAGS_WITH_VALUE_SET, ALLOWED_DROID_TRAILER, TRAILER_LINE_RE, THIRD_PARTY_HARNESS_TOKEN, HARNESS_NAME_RE, FORBIDDEN_EMAIL_RE, IDENTITY_ENV_VARS, IDENTITY_CONFIG_KEYS, COMMIT_FLAGS_WITH_VALUE;
var init_policy = __esm({
  "src/git-guard/policy.ts"() {
    "use strict";
    BLOCKED_GIT_SUBCOMMANDS = [
      "commit",
      "push",
      "branch",
      "checkout",
      "switch",
      "reset",
      "revert",
      "symbolic-ref",
      "fetch",
      "pull",
      "reflog",
      "stash",
      "worktree",
      "remote",
      "tag",
      "am",
      "merge",
      "rebase",
      "cherry-pick",
      "notes",
      "commit-tree",
      "filter-branch",
      "filter-repo",
      "replace",
      "send-email",
      "update-ref",
      "fast-import"
    ];
    BLOCKED_GIT_SUBCOMMAND_SET = new Set(
      BLOCKED_GIT_SUBCOMMANDS
    );
    GIT_GLOBAL_FLAGS_WITH_VALUE = [
      "-C",
      "-c",
      "--git-dir",
      "--work-tree",
      "--namespace",
      "--super-prefix",
      "--config-env",
      "--exec-path",
      "--attr-source",
      "--list-cmds"
    ];
    GIT_GLOBAL_FLAGS_WITH_VALUE_SET = new Set(
      GIT_GLOBAL_FLAGS_WITH_VALUE
    );
    ALLOWED_DROID_TRAILER = "Co-authored-by: factory-droid[bot] <138933559+factory-droid[bot]@users.noreply.github.com>";
    TRAILER_LINE_RE = /^\s*(?:co-authored-by|signed-off-by|authored-by|committed-by|helped-by|reviewed-by)\s*:\s*(.+)$/i;
    THIRD_PARTY_HARNESS_TOKEN = "(?:claude(?:\\s+code)?|anthropic|grok|xai|x\\.ai|antigravity|google\\s+antigravity|gemini(?:\\s+cli)?|codex|openai|cursor|windsurf|codeium|aider|(?:github\\s+)?copilot|cline|roo[\\s-]?code|devin|amazon\\s+q|qodo|(?:sourcegraph\\s+)?cody|\\bagy\\b)";
    HARNESS_NAME_RE = new RegExp(`\\b${THIRD_PARTY_HARNESS_TOKEN}\\b`, "i");
    FORBIDDEN_EMAIL_RE = /\b(?:noreply@(?:anthropic\.com|x\.ai|google\.com|openai\.com|cursor\.sh|codeium\.com)|(?:claude|anthropic)@anthropic\.com|grok@x\.ai|antigravity@google\.com|codex@openai\.com|aider@aider\.chat|cursoragent@cursor\.com)\b/i;
    IDENTITY_ENV_VARS = /* @__PURE__ */ new Set([
      "GIT_AUTHOR_NAME",
      "GIT_AUTHOR_EMAIL",
      "GIT_AUTHOR_DATE",
      "GIT_COMMITTER_NAME",
      "GIT_COMMITTER_EMAIL",
      "GIT_COMMITTER_DATE"
    ]);
    IDENTITY_CONFIG_KEYS = /* @__PURE__ */ new Set([
      "user.name",
      "user.email",
      "user.signingkey",
      "author.name",
      "author.email",
      "committer.name",
      "committer.email"
    ]);
    COMMIT_FLAGS_WITH_VALUE = /* @__PURE__ */ new Set([
      "-F",
      "--file",
      "-C",
      "--reuse-message",
      "-c",
      "--reedit-message",
      "--fixup",
      "--squash",
      "--date",
      "--template",
      "-t",
      "--cleanup",
      "--pathspec-from-file"
    ]);
  }
});

// src/acp/protected-paths.ts
import { lstatSync as lstatSync2, realpathSync as realpathSync3 } from "node:fs";
import { dirname as dirname3, isAbsolute as isAbsolute5, join as join5, parse as parse2, resolve as resolve4, sep as sep3 } from "node:path";
function physicalPath(path) {
  const { root } = parse2(path);
  let current2 = root;
  for (const part of path.slice(root.length).split(sep3)) {
    if (!part || part === ".") continue;
    if (part === "..") {
      current2 = dirname3(current2);
      continue;
    }
    const next = join5(current2, part);
    current2 = lstatSync2(next, { throwIfNoEntry: false }) ? realpathSync3(next) : next;
  }
  return current2;
}
function isClaudeSettingsPath(cwd, path) {
  const target = resolve4(cwd, path);
  if (claudeSettings.test(target)) return true;
  try {
    const raw = isAbsolute5(path) ? path : `${resolve4(cwd)}${sep3}${path}`;
    return [target, raw].some((candidate) => claudeSettings.test(physicalPath(candidate)));
  } catch {
    return true;
  }
}
var claudeSettings;
var init_protected_paths = __esm({
  "src/acp/protected-paths.ts"() {
    "use strict";
    claudeSettings = /[\\/]\.claude[\\/]settings(?:\.local)?\.json$/i;
  }
});

// src/acp/permissions.ts
import { randomUUID } from "node:crypto";
import { lstatSync as lstatSync3, realpathSync as realpathSync4 } from "node:fs";
import { isAbsolute as isAbsolute6, join as join6, relative as relative2, resolve as resolve5, sep as sep4 } from "node:path";
function isSensitivePath(rawPath) {
  const parts = rawPath.split(/[\\/]/).filter(Boolean);
  if (parts.some((p) => p === ".." || alwaysSensitiveSegment.test(p))) return true;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (sensitiveDataName.test(parts[i])) return true;
  }
  const base = parts[parts.length - 1];
  if (!base) return false;
  if (sourceCodeExt.test(base)) return false;
  return sensitiveDataName.test(base);
}
function isSafeDeniedLabel(value) {
  return typeof value === "string" && /^(?:pwd|(?:npm|pnpm|yarn) (?:run )?(?:test|lint|typecheck|build)|node --test)$/.test(value);
}
function workspaceRelative(cwd, path) {
  if (!path || path.length > 4096 || controls.test(path) || isSensitivePath(path)) return;
  const rel = relative2(cwd, resolve5(cwd, path));
  if (rel === ".." || rel.startsWith(`..${sep4}`) || isAbsolute6(rel)) return;
  return rel;
}
function safePath(cwd, path, rootRead = false) {
  const rel = workspaceRelative(cwd, path);
  if (rel === void 0) return false;
  let current2 = cwd;
  try {
    if (realpathSync4(cwd) !== cwd) return false;
    if (!rel) return rootRead && lstatSync3(cwd).isDirectory();
    for (const part of rel.split(sep4)) {
      current2 = join6(current2, part);
      if (lstatSync3(current2, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
    }
    return true;
  } catch {
    return false;
  }
}
function safeWrite(cwd, path) {
  return safePath(cwd, path) && !isClaudeSettingsPath(cwd, path);
}
function words(command) {
  if (!command || command.length > 512 || /[;&|`$<>\\]|[^\S ]/u.test(command) || controls.test(command)) return;
  const result = [];
  let rest = command.trim();
  while (rest) {
    const token = /^(?:(--[A-Za-z][A-Za-z-]*=)?(?:'([^']*)'|"([^"]*)")|([A-Za-z0-9_./:@%+=,-]+))(?=\s|$)/.exec(rest);
    if (!token) return;
    result.push(token[4] ?? `${token[1] ?? ""}${token[2] ?? token[3] ?? ""}`);
    if (result.length > 32) return;
    rest = rest.slice(token[0].length).trimStart();
  }
  return result;
}
function safeFile(cwd, path) {
  if (!safePath(cwd, path)) return false;
  try {
    return lstatSync3(resolve5(cwd, path)).isFile();
  } catch {
    return false;
  }
}
function testArgs(cwd, args, node) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") continue;
    if ((node ? ["--test-only"] : ["--run", "--runInBand", "--watch=false", "--watchAll=false"]).includes(arg)) continue;
    const name = arg.split("=")[0];
    if ((node ? ["--test-name-pattern"] : ["-t", "--testNamePattern", "--testPathPattern"]).includes(name)) {
      const value = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[++i];
      if (!value || value.length > 128 || !/^[\w][\w .:-]*$/.test(value)) return false;
      continue;
    }
    if (node && /^--test-concurrency=(?:[1-9]|[1-5]\d|6[0-4])$/.test(arg)) continue;
    if (arg.startsWith("-") || !/^[\w./ -]+\.(?:[cm]?[jt]sx?)$/.test(arg) || !safePath(cwd, arg)) return false;
  }
  return true;
}
function routineCommand(cwd, args) {
  const [binary, ...tail] = args;
  if (binary === "pwd") return !tail.length;
  if (binary === "ls") {
    if (!safePath(cwd, ".", true)) return false;
    let paths = false;
    return tail.every((arg) => {
      if (!paths && arg === "--") {
        paths = true;
        return true;
      }
      if (!paths && /^-[alh1]+$/.test(arg)) return true;
      paths = true;
      return !arg.startsWith("-") && safePath(cwd, arg, true);
    });
  }
  if (binary === "rg") {
    if (tail[0] !== "--no-config") return false;
    let files = false;
    let pattern = false;
    let paths = false;
    let count = 0;
    for (let i = 1; i < tail.length; i++) {
      const arg = tail[i];
      if (!paths && arg === "--files" && !pattern && !files) {
        files = true;
        continue;
      }
      if (!paths && ["-n", "--line-number", "-l", "--files-with-matches", "-F", "--fixed-strings"].includes(arg) && !files) continue;
      if (!paths && arg === "-e" && !files && !pattern) {
        const value = tail[++i];
        if (!value || value.length > 128) return false;
        pattern = true;
        continue;
      }
      if (!paths && arg === "--") {
        paths = true;
        continue;
      }
      if (arg.startsWith("-")) return false;
      if (!files && !pattern) {
        pattern = !!arg && arg.length <= 128;
        if (!pattern) return false;
        continue;
      }
      paths = true;
      if (!safeFile(cwd, arg)) return false;
      count++;
    }
    return count > 0 && count <= 16 && (files || pattern);
  }
  if (binary === "git") return readOnlyGitCommand(cwd, tail);
  if (binary === "node") return tail[0] === "--test" && testArgs(cwd, tail.slice(1), true);
  if (["npm", "pnpm", "yarn", "bun"].includes(binary ?? "")) {
    if (tail[0] === "run") tail.shift();
    return ["test", "lint", "typecheck", "build", "check"].includes(tail.shift() ?? "") && (!tail.length || testArgs(cwd, tail, false));
  }
  if (binary === "cargo") return safeCargoCommand(cwd, tail);
  if (binary === "cmake") return safeCmakeBuildCommand(cwd, tail);
  if (binary === "ctest") return safeCtestCommand(cwd, tail);
  if (binary === "pytest") return safePytestCommand(cwd, tail);
  if ((binary === "python" || binary === "python3") && tail[0] === "-m" && tail[1] === "pytest") {
    return safePytestCommand(cwd, tail.slice(2));
  }
  if (binary === "go") return safeGoCommand(cwd, tail);
  if (binary === "vitest" || binary === "jest") {
    const rest = binary === "vitest" && tail[0] === "run" ? tail.slice(1) : tail;
    return testArgs(cwd, rest, false);
  }
  if (binary === "tsc") return safeTscCommand(cwd, tail);
  if (binary === "bash") {
    return tail[0] === "-n" && tail.length >= 2 && tail.length <= 17 && tail.slice(1).every((arg) => !arg.startsWith("-") && safeFile(cwd, arg));
  }
  if (binary === "shellcheck") return safeShellcheckCommand(cwd, tail);
  if (binary === "ruff") return safeRuffCommand(cwd, tail);
  if (binary === "eslint") return safeEslintCommand(cwd, tail);
  if (binary === "make") return tail.length === 1 && (tail[0] === "test" || tail[0] === "check");
  return false;
}
function readOnlyGitCommand(cwd, tail) {
  if (tail.length === 0) return false;
  const parsed = parseGitSubcommand(tail);
  if (parsed.isBlocked || !parsed.subcommand || parsed.configOverrides.length > 0) return false;
  if (!READ_ONLY_GIT_SUBCOMMANDS.has(parsed.subcommand)) return false;
  for (const flag of parsed.globalFlags) {
    if (flag !== "--no-pager" && flag !== "-P") return false;
  }
  const subArgs = tail.slice(parsed.subcommandIndex + 1);
  let afterDoubleDash = false;
  for (let i = 0; i < subArgs.length; i += 1) {
    const arg = subArgs[i];
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (!afterDoubleDash && arg.startsWith("-")) {
      if (GIT_SAFE_BOOL_FLAGS.has(arg)) continue;
      if (/^-(?:[1-9]\d{0,3}|[nU]\d{1,3})$/.test(arg)) continue;
      if (/^-u(?:no|normal|all)$/.test(arg)) continue;
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        const flag = arg.slice(0, eq);
        const val = arg.slice(eq + 1);
        if (!GIT_SAFE_VALUE_FLAGS.has(flag) || !val || val.length > 128 || isSensitivePath(val)) return false;
        continue;
      }
      if (GIT_SAFE_VALUE_FLAGS.has(arg)) {
        const val = subArgs[++i];
        if (!val || val.length > 128 || isSensitivePath(val)) return false;
        continue;
      }
      return false;
    }
    if (!afterDoubleDash && arg.includes(":")) {
      const idxSpec = /^:(?:[0-3]:)?(.*)$/.exec(arg);
      const pathPart = idxSpec ? idxSpec[1] : arg.slice(arg.indexOf(":") + 1);
      if (!pathPart || isAbsolute6(pathPart) || pathPart.startsWith("\\") || isSensitivePath(pathPart) || !safePath(cwd, pathPart, true)) {
        return false;
      }
      continue;
    }
    if (isSensitivePath(arg)) return false;
    if (afterDoubleDash || arg.includes("/") || arg.includes("\\") || arg.startsWith(".")) {
      if (!safePath(cwd, arg, true)) return false;
    }
  }
  return true;
}
function safeCargoCommand(cwd, tail) {
  const [sub, ...rest] = tail;
  if (!sub || !["test", "check", "build", "clippy", "fmt"].includes(sub)) return false;
  const noVal = /* @__PURE__ */ new Set([
    "--workspace",
    "--all-targets",
    "--all-features",
    "--no-default-features",
    "--locked",
    "--offline",
    "--lib",
    "--bins",
    "--tests",
    "--benches",
    "--quiet",
    "-q",
    "--verbose",
    "-v",
    "--release",
    "--check",
    "--no-run",
    "--nocapture",
    "--no-fail-fast",
    "--"
  ]);
  const withVal = /* @__PURE__ */ new Set(["-p", "--package", "--bin", "--test", "--example", "--features", "--manifest-path", "-j", "--jobs"]);
  let passthrough = false;
  let fmtHasCheck = false;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--") {
      passthrough = true;
      continue;
    }
    if (passthrough) {
      if (arg === "--check") {
        fmtHasCheck = true;
        continue;
      }
      if (["--nocapture", "--exact", "--ignored", "--include-ignored", "--list", "-D", "warnings"].includes(arg)) continue;
      if (arg === "--test-threads") {
        const val = rest[++i];
        if (!val || !/^(?:[1-9]|[1-5]\d|6[0-4])$/.test(val)) return false;
        continue;
      }
      if (!arg.startsWith("-") && /^[\w:.-]{1,128}$/.test(arg)) continue;
      return false;
    }
    if (arg === "--check") {
      fmtHasCheck = true;
      continue;
    }
    if (noVal.has(arg)) continue;
    const eq = arg.indexOf("=");
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    if (withVal.has(flag)) {
      const val = eq === -1 ? rest[++i] : arg.slice(eq + 1);
      if (!val || !SAFE_IDENT.test(val)) return false;
      if (flag === "--manifest-path" && !safeFile(cwd, val)) return false;
      continue;
    }
    if (arg.startsWith("-")) return false;
    if (!/^[\w:.-]{1,128}$/.test(arg)) return false;
  }
  return sub === "fmt" ? fmtHasCheck : true;
}
function safeCmakeBuildCommand(cwd, tail) {
  if (tail[0] !== "--build" || tail.length < 2) return false;
  if (!safePath(cwd, tail[1], true)) return false;
  for (let i = 2; i < tail.length; i += 1) {
    const arg = tail[i];
    if (arg === "--target" || arg === "--config") {
      const val = tail[++i];
      if (!val || !/^[\w.-]{1,128}$/.test(val)) return false;
      if (arg === "--target" && /^(?:install|uninstall|package)(?:\/|$)/i.test(val)) return false;
      continue;
    }
    if (arg === "-j" || arg === "--parallel") {
      const next = tail[i + 1];
      if (next && /^(?:[1-9]|[1-5]\d|6[0-4])$/.test(next)) i += 1;
      continue;
    }
    if (/^(?:-j|--parallel=)(?:[1-9]|[1-5]\d|6[0-4])$/.test(arg)) continue;
    return false;
  }
  return true;
}
function safeCtestCommand(cwd, tail) {
  for (let i = 0; i < tail.length; i += 1) {
    const arg = tail[i];
    if (["--output-on-failure", "-V", "--verbose", "-Q", "--quiet", "--rerun-failed"].includes(arg)) continue;
    if (arg === "--test-dir") {
      const val = tail[++i];
      if (!val || !safePath(cwd, val, true)) return false;
      continue;
    }
    if (arg.startsWith("--test-dir=")) {
      if (!safePath(cwd, arg.slice("--test-dir=".length), true)) return false;
      continue;
    }
    if (arg === "-R" || arg === "-E" || arg === "-C") {
      const val = tail[++i];
      if (!val || !/^[\w .:-]{1,128}$/.test(val)) return false;
      continue;
    }
    if (arg === "-j" || arg === "--parallel") {
      const val = tail[++i];
      if (!val || !/^(?:[1-9]|[1-5]\d|6[0-4])$/.test(val)) return false;
      continue;
    }
    return false;
  }
  return true;
}
function safePytestCommand(cwd, tail) {
  for (let i = 0; i < tail.length; i += 1) {
    const arg = tail[i];
    if (["-q", "-v", "-vv", "-x", "-s", "--no-header", "--quiet", "--verbose"].includes(arg)) continue;
    if (/^--tb=(?:short|line|no|auto|native)$/.test(arg)) continue;
    if (/^--maxfail=(?:[1-9]\d?)$/.test(arg)) continue;
    if (arg === "-k") {
      const val = tail[++i];
      if (!val || !/^[\w .:-]{1,128}$/.test(val)) return false;
      continue;
    }
    if (arg.startsWith("-")) return false;
    const filePart = arg.split("::", 1)[0];
    if (!filePart || !safePath(cwd, filePart, true)) return false;
  }
  return true;
}
function safeGoCommand(cwd, tail) {
  const [sub, ...rest] = tail;
  if (sub !== "test" && sub !== "vet") return false;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (["-v", "-race", "-short", "-failfast"].includes(arg)) continue;
    if (/^-count=(?:[1-9]|10)$/.test(arg) || /^-timeout=\d{1,3}[sm]$/.test(arg)) continue;
    if (arg === "-run" || arg === "-timeout" || arg === "-count") {
      const val = rest[++i];
      if (!val || !/^[\w./:^$|-]{1,128}$/.test(val)) return false;
      continue;
    }
    if (arg.startsWith("-")) return false;
    if (arg === "./..." || arg === ".") continue;
    const cleaned = arg.endsWith("/...") ? arg.slice(0, -4) : arg;
    if (!cleaned || !safePath(cwd, cleaned, true)) return false;
  }
  return true;
}
function safeTscCommand(cwd, tail) {
  let hasNoEmit = false;
  for (let i = 0; i < tail.length; i += 1) {
    const arg = tail[i];
    if (arg === "--noEmit") {
      hasNoEmit = true;
      continue;
    }
    if (["--pretty", "--skipLibCheck", "--incremental"].includes(arg)) continue;
    if (arg === "-p" || arg === "--project") {
      const val = tail[++i];
      if (!val || !safePath(cwd, val, true)) return false;
      continue;
    }
    return false;
  }
  return hasNoEmit;
}
function safeShellcheckCommand(cwd, tail) {
  let files = 0;
  for (let i = 0; i < tail.length; i += 1) {
    const arg = tail[i];
    if (arg === "-s" || arg === "--shell") {
      const val = tail[++i];
      if (!val || !["sh", "bash", "dash", "ksh"].includes(val)) return false;
      continue;
    }
    if (arg === "-S" || arg === "--severity") {
      const val = tail[++i];
      if (!val || !["error", "warning", "info", "style"].includes(val)) return false;
      continue;
    }
    if (arg === "-f" || arg === "--format") {
      const val = tail[++i];
      if (!val || !["tty", "gcc", "json", "quiet"].includes(val)) return false;
      continue;
    }
    if (arg.startsWith("-")) return false;
    if (!safeFile(cwd, arg)) return false;
    files += 1;
  }
  return files > 0 && files <= 16;
}
function safeRuffCommand(cwd, tail) {
  const [sub, ...rest] = tail;
  if (sub === "check") {
    for (const arg of rest) {
      if (["--no-fix", "--quiet", "-q", "--statistics"].includes(arg)) continue;
      if (arg.startsWith("-") || !safePath(cwd, arg, true)) return false;
    }
    return true;
  }
  if (sub === "format") {
    let hasCheck = false;
    for (const arg of rest) {
      if (arg === "--check" || arg === "--diff") {
        hasCheck = true;
        continue;
      }
      if (arg.startsWith("-") || !safePath(cwd, arg, true)) return false;
    }
    return hasCheck;
  }
  return false;
}
function safeEslintCommand(cwd, tail) {
  let targets = 0;
  for (const arg of tail) {
    if (arg === "--quiet" || /^--max-warnings=(?:\d{1,3})$/.test(arg)) continue;
    if (arg.startsWith("-") || !safePath(cwd, arg, true)) return false;
    targets += 1;
  }
  return targets > 0 && targets <= 16;
}
function safeCommand(cwd, command) {
  const args = words(command);
  if (args && routineCommand(cwd, args)) return true;
  if (sensitive.test(command) || command.length > 512 || command.includes("..")) return false;
  const write = /^(?:echo|printf) [\w .%'"\\-]+(?: *> *>? *([\w./-]+))?$/.exec(command);
  if (write) return !write[1] || safeWrite(cwd, write[1]);
  const touch = /^touch ([\w./-]+)$/.exec(command);
  if (touch) return !touch[1].startsWith("-") && safeWrite(cwd, touch[1]);
  return false;
}
function isValidLabel(value) {
  return typeof value === "string" && !!value.trim() && value.length <= 512 && !controls.test(value);
}
function ineligibleCheck(request) {
  const { command, paths, cwd, kind } = request;
  if (!isAbsolute6(cwd)) return "ineligible_cwd";
  if (!Array.isArray(paths) || paths.length > 16) return "ineligible_path_count";
  if (!isValidLabel(request.conversationId) || !isValidLabel(request.toolCallId)) return "ineligible_identifier";
  if (!isValidLabel(request.title)) return "ineligible_title";
  if (!paths.every((path) => typeof path === "string" && (kind === "edit" ? safeWrite(cwd, path) : safePath(cwd, path, kind === "read")))) {
    return "ineligible_path_safety";
  }
  if (kind === "execute") {
    if (paths.length !== 0) return "ineligible_path_count";
    if (typeof command !== "string") return "ineligible_command_fields";
    if (!safeCommand(cwd, command)) return "ineligible_command_restriction";
    return;
  }
  if (kind !== "edit" && kind !== "read") return "ineligible_kind";
  if (paths.length === 0) return "ineligible_path_count";
  if (command !== void 0) return "ineligible_command_fields";
  return;
}
function isEligiblePermission(request) {
  return ineligibleCheck(request) === void 0;
}
function fileLocationCheck(location, target) {
  if (!onlyFields(location, ["path", "line"])) return "unrecognized_location_shape";
  if (location.path !== target) return "unrecognized_location_path";
  const { line } = location;
  if (Object.hasOwn(location, "line") && line !== null && !(typeof line === "number" && Number.isInteger(line) && line >= 1 && line <= 4294967295)) {
    return "unrecognized_location_line";
  }
  return;
}
function matchesFileLocation(location, target) {
  return fileLocationCheck(location, target) === void 0;
}
function classifyUnrecognizedEditShape(rawInput) {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) return "s0";
  const ownKeys = Reflect.ownKeys(rawInput);
  if (ownKeys.length === 0 || ownKeys.length > 3) return "s0";
  const stringKeys = [];
  for (const key of ownKeys) {
    if (typeof key !== "string") return "s0";
    stringKeys.push(key);
  }
  stringKeys.sort();
  return UNRECOGNIZED_EDIT_SHAPE_BY_KEYS.get(JSON.stringify(stringKeys)) ?? "s0";
}
function inspectFileContent(call, cwd, gate = "file_content") {
  try {
    const raw = call.rawInput;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const targets = [...fileFields, "Path"].filter((field) => Object.hasOwn(raw, field));
    const proto = Object.getPrototypeOf(raw);
    const writeShape = targets[0] === "Path" && Object.hasOwn(raw, "Content") && Object.keys(raw).every((key) => ["Path", "Content", "Overwrite"].includes(key));
    const multiShape = targets[0] === "Path" && Object.hasOwn(raw, "Edits") && Object.keys(raw).every((key) => ["Path", "Edits"].includes(key));
    const replacementShape = gate !== "file_shape" && (proto === Object.prototype || proto === null) && targets.length === 1 && targets[0] === "Path" && Object.hasOwn(raw, "Target") && Object.hasOwn(raw, "Replacement") && Reflect.ownKeys(raw).length === 3;
    const simpleShape = gate !== "file_shape" || writeShape || targets.length === 1 && Object.keys(raw).length === 2 && Object.hasOwn(raw, "content") && typeof raw.content === "string";
    const value = targets.length === 1 ? raw[targets[0]] : void 0;
    const { content, locations } = call;
    const target = typeof value === "string" && workspaceRelative(cwd, value) && value.trim() ? value : void 0;
    if ((content == null || Array.isArray(content) && !content.length) && gate === "file_content" && !multiShape) return;
    const locationStatus = () => {
      if (locations == null || Array.isArray(locations) && !locations.length) return "absent";
      if (!Array.isArray(locations) || locations.length > 1) return "conflicting";
      if (!Object.hasOwn(locations, 0)) return "conflicting";
      const loc = locations[0];
      if (!target || !onlyFields(loc, ["path", "line"]) || loc.path !== target) return "conflicting";
      return matchesFileLocation(loc, target) ? "matching" : loc.line === void 0 ? "unsupported_line" : "conflicting";
    };
    const previewStatus = () => {
      if (content == null || Array.isArray(content) && !content.length) return "absent";
      if (!Array.isArray(content)) return "other";
      if (content.length > 1) {
        if (!multiShape || content.length > 64) return "multiple";
        let otherDiff = false;
        for (let i = 0; i < content.length; i++) {
          if (!Object.hasOwn(content, i)) return "other";
          const item2 = content[i];
          if (!item2 || typeof item2 !== "object" || item2.type !== "diff") return "other";
          if (!target || item2.path !== target || !isAbsolute6(target) || typeof item2.oldText !== "string") {
            otherDiff = true;
          }
        }
        return otherDiff ? "other_diff" : "multiple";
      }
      if (!Object.hasOwn(content, 0)) return "other";
      const item = content[0];
      if (!item || typeof item !== "object" || item.type !== "diff") return "other";
      return target && item.path === target && isAbsolute6(target) && typeof item.oldText === "string" ? "same_target_diff" : "other_diff";
    };
    const hasItemMeta = (list) => {
      if (!Array.isArray(list)) return false;
      const limit = Math.min(list.length, 65);
      for (let i = 0; i < limit; i++) {
        const entry = Object.hasOwn(list, i) ? list[i] : void 0;
        if (entry != null && typeof entry === "object" && entry._meta != null) {
          return true;
        }
      }
      return false;
    };
    return {
      gate,
      target: target && simpleShape ? "single" : "invalid",
      location: locationStatus(),
      preview: previewStatus(),
      output: call.rawOutput != null,
      metadata: call._meta != null || hasItemMeta(content) || hasItemMeta(locations),
      directory: "Cwd" in raw || "cwd" in raw,
      ...target && replacementShape ? { replacement: true } : {}
    };
  } catch {
    return;
  }
}
function describeAction(sessionId, cwd, call) {
  const fail = (check2, fileGate) => ({
    ok: false,
    rejection: { check: check2, ...fileGate && { fileGate } }
  });
  const raw = call.rawInput;
  if (raw != null && (typeof raw !== "object" || Array.isArray(raw))) return fail("unrecognized_input_shape");
  if (![sessionId, call.toolCallId].every((value) => typeof value === "string" && value.trim() && value.length <= 512 && !controls.test(value))) {
    return fail("unrecognized_identifier");
  }
  if (call.title != null && (typeof call.title !== "string" || call.title.length > 512 || controls.test(call.title))) {
    return fail("unrecognized_title");
  }
  if (call.kind === "read" || call.kind === "edit") {
    if (!onlyFields(raw, [...fileFields, "Cwd", "cwd"])) {
      if (!raw) return fail("unrecognized_input_shape");
      return fail("unrecognized_file_fields", "file_shape");
    }
    if ("Cwd" in raw && "cwd" in raw) return fail("unrecognized_cwd");
    if (call.content?.length) return fail("unrecognized_preview", "file_content");
    if (call.rawOutput != null) return fail("unrecognized_output");
    if (call._meta != null) return fail("unrecognized_metadata");
    const targets = fileFields.filter((field) => field in raw);
    if (targets.length !== 1) return fail("unrecognized_target_count");
    const target = raw[targets[0]];
    if (typeof target !== "string" || !target.trim()) return fail("unrecognized_target_type");
    if ((call.locations?.length ?? 0) > 1) return fail("unrecognized_location_count");
    if (call.locations) {
      for (let i = 0; i < call.locations.length; i++) {
        if (!Object.hasOwn(call.locations, i)) continue;
        const locCheck = fileLocationCheck(call.locations[i], target);
        if (locCheck) return fail(locCheck, "file_location");
      }
    }
  }
  const actionFields = ["CommandLine", "command", "command_line", "Cwd", "cwd", ...fileFields];
  if (call.kind === "execute" && !onlyFields(raw, [
    ...actionFields,
    "SafeToAutoRun",
    "WaitMsBeforeAsync",
    "Blocking",
    "description"
  ])) {
    return fail(raw ? "unrecognized_execute_fields" : "unrecognized_input_shape");
  }
  const commands = [raw?.CommandLine, raw?.command, raw?.command_line].filter((x) => x !== void 0);
  if (commands.length > 1 || commands.length && typeof commands[0] !== "string") {
    return fail("unrecognized_command_fields");
  }
  for (const dir of [raw?.Cwd, raw?.cwd]) {
    if (dir !== void 0 && (typeof dir !== "string" || !dir.trim() || !safePath(cwd, dir, true) || resolve5(cwd, dir) !== cwd)) {
      return fail("unrecognized_cwd");
    }
  }
  const paths = (call.locations ?? []).map(({ path }) => path);
  const rawPaths = [raw?.TargetFile, raw?.AbsolutePath, raw?.path, raw?.file_path].filter((path) => path !== void 0);
  if (new Set(rawPaths).size > 1) return fail("unrecognized_target_conflict");
  for (const path of [raw?.TargetFile, raw?.AbsolutePath, raw?.path, raw?.file_path]) {
    if (path !== void 0 && (typeof path !== "string" || !path.trim())) return fail("unrecognized_target_type");
    if (path) paths.push(path);
  }
  return {
    ok: true,
    request: {
      conversationId: sessionId,
      cwd,
      kind: call.kind ?? "",
      toolCallId: randomUUID(),
      title: "Review workspace action",
      command: commands[0],
      paths: [...new Set(paths)]
    }
  };
}
function onlyFields(value, fields3) {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).every((key) => fields3.includes(key));
}
function grokExecute(params, cwd) {
  const { toolCall: call, options, _meta: meta } = params;
  if (call.kind !== "execute") return;
  if (call.title != null && (typeof call.title !== "string" || call.title.length > 512 || controls.test(call.title))) return;
  const { rawInput: raw, toolCallId: id, _meta: toolMeta } = call;
  if (typeof id !== "string" || !id.trim() || id.length > 512 || controls.test(id.replace(/[\r\n]/g, ""))) return;
  if (new Set(options.map((o) => o.kind)).size !== options.length || options.some((o) => o._meta != null) || !options.some((o) => o.kind === "allow_once" && o.optionId === "allow-once") || !options.some((o) => o.kind === "reject_once" && o.optionId === "reject-once")) return;
  if (call.locations?.length || call.content?.length || call.rawOutput != null || !onlyFields(raw, ["command", "variant", "description", "is_background"]) || typeof raw.command !== "string") return;
  if (raw.variant !== "Bash" || typeof raw.description !== "string" || raw.is_background !== false || !onlyFields(meta, ["prefix", "highlighted_words", "suffix", "approvalId"]) || typeof meta.approvalId !== "string" || !meta.approvalId.trim() || meta.approvalId.length > 512 || /[\p{Cc}\p{Cf}]/u.test(meta.approvalId) || !Array.isArray(meta.prefix) || meta.prefix.length || !Array.isArray(meta.suffix) || meta.suffix.length || !Array.isArray(meta.highlighted_words) || !meta.highlighted_words.every((x) => typeof x === "string" && /^\S+$/.test(x)) || meta.highlighted_words.join(" ") !== raw.command) return;
  if (!onlyFields(toolMeta, ["x.ai/tool", "x.ai/requestingSessionId"]) || toolMeta["x.ai/requestingSessionId"] !== params.sessionId) return;
  const tool = toolMeta["x.ai/tool"];
  if (!onlyFields(tool, ["version", "name", "kind", "namespace", "label", "read_only", "input"]) || tool.version !== 1 || tool.kind !== "execute" || tool.namespace !== "grok_build" || tool.read_only !== false || tool.label !== "Run Command" || typeof tool.name !== "string" || !["run_terminal_command", "run_terminal_cmd", "bash"].includes(tool.name) || !onlyFields(tool.input, ["command", "description"]) || tool.input.command !== raw.command || tool.input.description !== raw.description) return;
  return {
    conversationId: params.sessionId,
    cwd,
    kind: "execute",
    toolCallId: randomUUID(),
    title: "Review workspace command",
    command: raw.command,
    paths: []
  };
}
function isPermissionExpiry(signal) {
  const timer = permissionTimers.get(signal);
  return timer?.aborted === true && timer.reason === signal.reason;
}
async function decidePermission(params, options, signal, seen, onBlocked, provider, onDenied) {
  const cancelled = { outcome: { outcome: "cancelled" } };
  const { options: choices, toolCall, sessionId } = params;
  const allow = choices.find((x) => x.kind === "allow_once");
  const reject = choices.find((x) => x.kind === "reject_once");
  const deny = (reason, validOptions = true, fileGate, check2) => {
    if (onDenied) {
      try {
        if (signal.aborted) onDenied("request_cancelled");
        else if (provider === "antigravity") {
          const gate = fileGate && toolCall.kind === "edit" ? fileGate : void 0;
          const candidate = check2 ? toolCall.kind === "edit" && reason === "request_unrecognized" && check2 === "unrecognized_file_fields" ? { check: check2, editShape: classifyUnrecognizedEditShape(toolCall.rawInput) } : { check: check2 } : void 0;
          const verified = permissionDenialDetailOf(reason, candidate, toolCall.kind ?? "unknown", { provider });
          if (verified) onDenied(reason, gate, verified);
          else if (gate) onDenied(reason, gate);
          else onDenied(reason);
        } else {
          onDenied(reason);
        }
      } catch {
      }
    }
    return signal.aborted || !validOptions || !reject ? cancelled : { outcome: { outcome: "selected", optionId: reject.optionId } };
  };
  if (signal.aborted) return deny("request_cancelled", false);
  if (!allow || !reject || choices.length > 4 || choices.some((x) => typeof x.optionId !== "string" || !x.optionId.trim() || x.optionId.length > 512 || controls.test(x.optionId) || !["allow_once", "reject_once", "allow_always", "reject_always"].includes(x.kind)) || new Set(choices.map((x) => x.optionId)).size !== choices.length || new Set(choices.map((x) => x.kind)).size !== choices.length || provider === "grok" && (reject.optionId !== "reject-once" || allow.optionId !== "allow-once" || choices.some((x) => x._meta != null))) return deny("options_invalid", false);
  const fresh = !seen.has(toolCall.toolCallId);
  seen.add(toolCall.toolCallId);
  if (!fresh) return deny("request_repeated");
  if ((toolCall.kind === "read" || toolCall.kind === "edit") && params._meta != null) {
    return deny("request_unrecognized", true, void 0, "unrecognized_request_metadata");
  }
  const native = provider === "antigravity" && params._meta == null;
  const edit = native ? nativeEdit(toolCall) : void 0;
  if (edit && !edit.create) {
    const previewFailure = edit.edits ? multiPreviewCheck(toolCall, edit.path, edit.edits.length) : replacementPreviewCheck(toolCall, edit.path);
    if (previewFailure) return deny("request_unrecognized", true, "file_content", previewFailure);
    if (edit.edits) {
      const locationFailure = multiLocationCheck(toolCall, edit.path);
      if (locationFailure) return deny("request_unrecognized", true, "file_location", locationFailure);
    }
  }
  const call = edit ? { ...toolCall, rawInput: { TargetFile: edit.path }, content: [] } : native ? { ...toolCall, rawInput: nativeInput(toolCall) } : toolCall;
  let request;
  if (provider === "grok") {
    const grok = grokExecute(params, options.cwd);
    if (!grok) return deny("request_unrecognized");
    request = grok;
  } else {
    const described = describeAction(sessionId, options.cwd, call);
    if (!described.ok) {
      return deny("request_unrecognized", true, described.rejection.fileGate, described.rejection.check);
    }
    request = described.request;
  }
  const ineligible = ineligibleCheck(request);
  if (ineligible) return deny("request_ineligible", true, void 0, ineligible);
  const identity = edit && editIdentity(options.cwd, edit, toolCall);
  if (edit && !identity) return deny("request_ineligible", true, void 0, "ineligible_path_safety");
  if (!options.onPermission && request.kind === "execute" && !request.paths.length && isSafeDeniedLabel(request.command)) {
    onBlocked?.(request.command);
  }
  if (!options.onPermission) return deny("review_disabled");
  {
    const timer = AbortSignal.timeout(12e4);
    const decision = AbortSignal.any([signal, timer]);
    permissionTimers.set(decision, timer);
    let stop = () => {
    };
    const aborted2 = new Promise((done) => {
      stop = () => done();
      if (decision.aborted) done();
      else decision.addEventListener("abort", stop, { once: true });
    });
    try {
      const answer = await Promise.race([
        options.onPermission(request, decision),
        aborted2
      ]);
      if (signal.aborted) return deny("request_cancelled");
      if (isPermissionExpiry(decision)) return deny("review_expired");
      if (answer === "allow_once" && !decision.aborted) {
        if (edit && (!safePath(options.cwd, edit.path) || editIdentity(options.cwd, edit, toolCall) !== identity)) {
          return deny("request_ineligible", true, void 0, "ineligible_path_safety");
        }
        return { outcome: { outcome: "selected", optionId: allow.optionId } };
      }
      return deny("review_not_approved");
    } catch {
      return deny("review_failed");
    } finally {
      decision.removeEventListener("abort", stop);
    }
  }
}
var sensitive, controls, alwaysSensitiveSegment, sensitiveDataName, sourceCodeExt, READ_ONLY_GIT_SUBCOMMANDS, GIT_SAFE_BOOL_FLAGS, GIT_SAFE_VALUE_FLAGS, SAFE_IDENT, UNRECOGNIZED_EDIT_SHAPE_BY_KEYS, fileFields, permissionTimers;
var init_permissions = __esm({
  "src/acp/permissions.ts"() {
    "use strict";
    init_antigravity_input();
    init_diagnostics();
    init_policy();
    init_protected_paths();
    sensitive = /(?:\b(?:git|gh|sudo|token|password|secret|authorization|credentials?)\b|\.env\b|\.ssh\b|\.git\b|api[_-]?key|private[_-]?key|[\p{Cc}\p{Cf}])/iu;
    controls = /[\p{Cc}\p{Cf}]/u;
    alwaysSensitiveSegment = /(?:\.(?:git|ssh|env|aws)\b|^(?:\.npmrc|\.netrc|\.pypirc|\.dockerconfigjson|id_(?:rsa|ed25519|ecdsa|dsa)|auth\.v2\.keyring)$|\.(?:pem|p12|pfx|key|jks|keystore|keyring)$|api[\s_-]?key|private[\s_-]?key|(?:^|[\W_])sudo(?:[\W_]|$))/i;
    sensitiveDataName = /(?:^|[\W_])(?:authorization|credentials?|secrets?|tokens?|passwords?)(?:[\W_]|$)/i;
    sourceCodeExt = /\.(?:[cm]?[jt]sx?|rs|go|py|rb|java|kt|kts|c|cc|cpp|cxx|h|hh|hpp|cs|php|swift|scala|zig|lua|exs?)$/i;
    READ_ONLY_GIT_SUBCOMMANDS = /* @__PURE__ */ new Set([
      "status",
      "diff",
      "log",
      "show",
      "blame",
      "rev-parse",
      "ls-files",
      "describe",
      "shortlog",
      "branch",
      "tag",
      "rev-list",
      "merge-base",
      "show-ref",
      "for-each-ref",
      "name-rev",
      "check-ignore",
      "version"
    ]);
    GIT_SAFE_BOOL_FLAGS = /* @__PURE__ */ new Set([
      "-s",
      "--short",
      "-b",
      "--branch",
      "--porcelain",
      "--ignored",
      "-u",
      "--untracked-files",
      "--stat",
      "--numstat",
      "--shortstat",
      "--name-only",
      "--name-status",
      "--cached",
      "--staged",
      "--summary",
      "--no-patch",
      "-p",
      "--patch",
      "--word-diff",
      "--oneline",
      "--graph",
      "--decorate",
      "--all",
      "-a",
      "-r",
      "--remotes",
      "-v",
      "-vv",
      "--verbose",
      "-q",
      "--quiet",
      "--abbrev-commit",
      "--no-merges",
      "--first-parent",
      "--follow",
      "--reverse",
      "--show-current",
      "-l",
      "--list",
      "--tags",
      "--branches",
      "--abbrev-ref",
      "--show-toplevel",
      "--git-common-dir",
      "--is-inside-work-tree",
      "--verify",
      "--count",
      "--left-right",
      "--ancestry-path",
      "--no-color",
      "--color",
      "--no-ext-diff",
      "--no-textconv",
      "-w",
      "--ignore-all-space",
      "--ignore-space-change",
      "--check",
      "--others",
      "--modified",
      "--deleted",
      "--exclude-standard",
      "--full-name",
      "--always",
      "--dirty",
      "--long",
      "--exact-match",
      "--no-abbrev"
    ]);
    GIT_SAFE_VALUE_FLAGS = /* @__PURE__ */ new Set([
      "-n",
      "--max-count",
      "--skip",
      "--since",
      "--until",
      "--after",
      "--before",
      "--author",
      "--grep",
      "--format",
      "--pretty",
      "--date",
      "--contains",
      "--no-contains",
      "--merged",
      "--no-merged",
      "--points-at",
      "--sort",
      "--unified",
      "-U",
      "-u",
      "--untracked-files",
      "--porcelain",
      "--color",
      "--abbrev",
      "-L",
      "--match"
    ]);
    SAFE_IDENT = /^[\w./:@-]{1,128}$/;
    UNRECOGNIZED_EDIT_SHAPE_BY_KEYS = /* @__PURE__ */ new Map([
      [JSON.stringify(["Path"]), "s1"],
      [JSON.stringify(["Content", "Path"]), "s2"],
      [JSON.stringify(["Content", "Overwrite", "Path"]), "s3"],
      [JSON.stringify(["Path", "Replacement", "Target"]), "s4"],
      [JSON.stringify(["Replacement", "Target"]), "s5"]
    ]);
    fileFields = ["TargetFile", "AbsolutePath", "path", "file_path"];
    permissionTimers = /* @__PURE__ */ new WeakMap();
  }
});

// src/acp/settings.ts
import { basename as basename2, isAbsolute as isAbsolute7, resolve as resolve6 } from "node:path";
function launchArgs(adapter, options) {
  const expected = launches.get(adapter.id);
  const approved2 = expected?.launch;
  if (!approved2 || adapter.agentLabel !== expected.agentLabel || adapter.protocol !== "acp" || adapter.launch?.command !== approved2.command || !Array.isArray(adapter.launch.args) || adapter.launch.args.length !== approved2.args.length || approved2.args.some((arg, i) => arg !== adapter.launch.args[i]) || adapter.binary !== approved2.command && !(isAbsolute7(adapter.binary) && basename2(adapter.binary) === approved2.command)) {
    throw new TurnError("Requires an approved provider and exact ACP launch.");
  }
  if (options.allowShell !== void 0 || options.dangerouslySkipPermissions) {
    throw new TurnError("ACP does not support shell permission overrides or bypasses.");
  }
  if (options.jsonSchema !== void 0) throw new TurnError("ACP does not support jsonSchema.");
  if (options.model !== void 0 && !isSafeModelId(options.model)) throw new TurnError("Invalid model ID.");
  if (options.effort !== void 0 && !isSafeEffort(options.effort)) throw new TurnError("Invalid effort.");
  if (options.conversationId !== void 0 && !options.conversationId.trim()) {
    throw new TurnError("Cannot resume an empty ACP session ID. Start a new conversation explicitly.");
  }
  const args = [...approved2.args];
  if (adapter.id === "codex") {
    if (options.mode !== void 0 || options.sandbox !== void 0 || options.addDirs?.length) {
      throw new TurnError("Codex requires its fixed workspace sandbox. Mode, sandbox and directory overrides are unsupported.");
    }
    if (options.effort !== void 0 && !options.model) throw new TurnError("Codex effort requires an explicit model.");
    return args;
  }
  if (adapter.id === "claude") {
    if (options.mode !== void 0 || options.sandbox !== void 0 || options.addDirs?.length) {
      throw new TurnError("Claude Code requires its fixed acceptEdits ACP-reviewed policy. Mode, sandbox and directory overrides are unsupported.");
    }
    if (options.effort !== void 0 && !options.model) throw new TurnError("Claude effort requires an explicit model.");
    if (options.effort !== void 0 && !isClaudeEffort(options.effort)) {
      throw new TurnError("Unsupported Claude effort level.");
    }
    if (options.conversationId !== void 0 && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(options.conversationId)) {
      throw new TurnError("Invalid Claude Code session ID.");
    }
    return args;
  }
  if (adapter.id === "grok") {
    if (options.mode !== void 0) throw new TurnError("Grok ACP does not support mode selection.");
    if (options.sandbox !== void 0) throw new TurnError("Grok ACP sandbox options are not supported.");
    if (options.addDirs?.length) throw new TurnError("Grok ACP does not support additional directories.");
    return args;
  }
  if (options.mode !== void 0 && !agyModes.has(options.mode)) {
    throw new TurnError("Unsupported ACP mode. Use Droid for read-only or always-ask work.");
  }
  if (options.sandbox) args.push("--sandbox");
  for (const dir of options.addDirs ?? []) {
    if (!dir.trim()) throw new TurnError("An additional directory cannot be empty.");
    args.push("--add-dir", resolve6(options.cwd, dir));
  }
  return args;
}
function select(config2, category) {
  const matches = config2.filter((x) => (x.category ?? x.id) === category);
  const item = matches[0];
  return matches.length === 1 && item?.type === "select" && item.id.trim() && !config2.some((x) => x !== item && x.id === item.id) ? item : void 0;
}
function values(config2, id) {
  const items = select(config2, id)?.options ?? [];
  return items.flatMap((x) => "options" in x ? x.options : [x]).map((x) => x.value);
}
function current(config2, id) {
  const value = select(config2, id)?.currentValue;
  if (value && value.trim() === value && values(config2, id).filter((x) => x === value).length === 1) return value;
}
function matchesSettings(config2, expected) {
  return (expected.model === void 0 || current(config2, "model") === expected.model) && (expected.effort === void 0 || current(config2, "thought_level") === expected.effort) && (expected.mode === void 0 || current(config2, "mode") === expected.mode);
}
async function configure(provider, agent, sessionId, config2, options, signal) {
  const { model, effort } = normalizeModelSelection(provider, options.model, options.effort);
  const requested = { model, thought_level: effort, mode: options.mode };
  for (const [id, value] of Object.entries(requested)) {
    if (value === void 0) continue;
    const setting = select(config2, id);
    if (!setting || !value || values(config2, id).filter((x) => x === value).length !== 1) {
      throw new TurnError(`Requested ${id} is not available in this ACP session.`);
    }
    if (setting.currentValue !== value) {
      signal.throwIfAborted();
      const reply = await agent.request("session/set_config_option", { sessionId, configId: setting.id, value });
      if (!Array.isArray(reply?.configOptions)) {
        throw new TurnError(`The ACP server did not apply the requested ${id}.`);
      }
      config2 = reply.configOptions;
      if (current(config2, id) !== value) throw new TurnError(`The ACP server did not apply the requested ${id}.`);
    }
  }
  for (const [id, value] of Object.entries(requested)) {
    if (value !== void 0 && current(config2, id) !== value) {
      throw new TurnError(`The ACP server did not apply the requested ${id}.`);
    }
  }
  const mode = select(config2, "mode")?.currentValue;
  if (mode && (provider !== "antigravity" || !agyModes.has(mode))) throw new TurnError("Unsupported ACP permission mode.");
  const confirmedModel = current(config2, "model");
  const confirmedEffort = current(config2, "thought_level");
  return {
    ...isSafeModelId(confirmedModel) && { model: confirmedModel },
    ...isSafeEffort(confirmedEffort) && { effort: confirmedEffort }
  };
}
var TurnError, agyModes, launches;
var init_settings = __esm({
  "src/acp/settings.ts"() {
    "use strict";
    init_antigravity();
    init_claude();
    init_codex2();
    init_grok();
    init_types2();
    TurnError = class extends Error {
    };
    agyModes = /* @__PURE__ */ new Set(["default", "accept-edits", "plan"]);
    launches = /* @__PURE__ */ new Map([
      ["antigravity", new AntigravityAdapter()],
      ["claude", new ClaudeAdapter()],
      ["codex", new CodexAdapter()],
      ["grok", new GrokAdapter()]
    ]);
  }
});

// src/acp/index.ts
var acp_exports = {};
__export(acp_exports, {
  isEligiblePermission: () => isEligiblePermission,
  runAcpTurn: () => runAcpTurn
});
import { spawn as spawn2 } from "node:child_process";
import { realpath } from "node:fs/promises";
import { Socket } from "node:net";
import { resolve as resolve7 } from "node:path";
import { Readable, Writable } from "node:stream";
function workerEnv(provider, { cwd, extraEnv }) {
  if (provider === "codex") return codexEnv(cwd, extraEnv);
  if (provider === "antigravity") return { ...process.env, ...extraEnv, AGY_CLI_DISABLE_AUTO_UPDATE: "true" };
  return vettedEnv(provider, cwd, extraEnv);
}
function reapTools(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error2) {
    if (error2.code !== "ESRCH") return false;
  }
  try {
    return process.kill(-pid, "SIGKILL");
  } catch (error2) {
    return error2.code === "ESRCH";
  }
}
async function shutdown(child, closed, grace) {
  let sent;
  const kill = (signal) => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    try {
      const delivered = process.platform === "win32" ? child.kill(signal) : process.kill(-child.pid, signal);
      if (delivered) sent = signal;
    } catch (error2) {
      if (error2.code !== "ESRCH") throw error2;
    }
  };
  child.stdin.end();
  const terminate = setTimeout(() => kill("SIGTERM"), grace);
  const force = setTimeout(() => kill("SIGKILL"), grace * 2);
  try {
    await closed;
    return sent;
  } finally {
    clearTimeout(terminate);
    clearTimeout(force);
  }
}
async function session(agent, options, events, signal) {
  const init = await agent.request("initialize", { protocolVersion: 1, clientCapabilities: {} });
  if (init.protocolVersion !== 1) {
    events.result.adapterIssue = "protocol_version";
    throw new TurnError("The harness did not negotiate ACP v1.");
  }
  if (events.result.provider === "grok" && init.authMethods?.length) {
    if (!init.authMethods.some((method) => method.id === "cached_token")) throw RequestError.authRequired();
    signal.throwIfAborted();
    await agent.request("authenticate", { methodId: "cached_token", _meta: { headless: true } });
  }
  const caps = init.agentCapabilities;
  const params = { cwd: options.cwd, mcpServers: [] };
  if (events.result.provider === "codex" && options.model !== void 0) {
    if (!caps?.sessionCapabilities?.options) throw new TurnError("Codex did not advertise initial session settings.");
    params.configOptions = [{ configId: "model", value: options.model }];
    if (options.effort !== void 0) params.configOptions.push({ configId: "thought_level", value: options.effort });
  }
  let sessionId = options.conversationId;
  let config2;
  signal.throwIfAborted();
  if (sessionId === void 0) {
    const created = await agent.request("session/new", params);
    sessionId = created.sessionId;
    config2 = created.configOptions ?? [];
  } else {
    const resume = { ...params, sessionId };
    let restored;
    if (caps?.sessionCapabilities?.resume) {
      try {
        restored = await agent.request("session/resume", resume);
      } catch (err) {
        if (err instanceof RequestError && err.code === -32601 && caps?.loadSession) {
          signal.throwIfAborted();
          restored = await agent.request("session/load", { ...params, sessionId });
        } else {
          throw err;
        }
      }
    } else if (caps?.loadSession) {
      restored = await agent.request("session/load", { ...params, sessionId });
    }
    if (!restored || "sessionId" in restored && restored.sessionId !== sessionId) {
      throw new TurnError("Cannot restore this ACP session. Start a new conversation explicitly.");
    }
    config2 = restored.configOptions ?? [];
  }
  if (!sessionId?.trim()) {
    events.result.adapterIssue = "session_missing";
    throw new TurnError("The ACP server returned no session ID.");
  }
  events.result.conversationId = sessionId;
  return { sessionId, config: config2, canClose: !!caps?.sessionCapabilities?.close };
}
async function execute(adapter, options, events, signal, grace, onDrift) {
  const args = launchArgs(adapter, options);
  const result = events.result;
  const disclosure = adapter.id === "codex" ? "Codex workspace edits and commands, including builds and tests, may run without prompting. All permission requests are denied. No escalation approvals are available." : adapter.id === "claude" ? "Claude Agent SDK: workspace reads, searches, and edits may run without prompting; other eligible requests are sent via ACP for review. No shell or bypass." : `${adapter.displayName} rules may allow or deny actions without prompting. Only requests sent via ACP can be reviewed.`;
  result.warnings.push(disclosure);
  events.emit({ type: "status", state: "starting", message: disclosure });
  const decisions = new AbortController();
  const seen = /* @__PURE__ */ new Set();
  let live = false;
  let configured = false;
  const app = new ClientApp().onNotification("session/update", ({ params }) => {
    if (!configured || signal.aborted || params.sessionId !== result.conversationId) return;
    if (params.update.sessionUpdate === "config_option_update" && !matchesSettings(params.update.configOptions, { model: result.model, effort: result.effort, mode: options.mode })) {
      onDrift();
      return;
    }
    if (live) events.update(params.update);
  }).onRequest("session/request_permission", async ({ params, signal: withdrawn }) => {
    if (!live || params.sessionId !== result.conversationId || signal.aborted) {
      return { outcome: { outcome: "cancelled" } };
    }
    if (adapter.id === "codex") {
      events.deny(params.toolCall.toolCallId, params.toolCall.kind, void 0, "no_escalation");
      return { outcome: { outcome: "cancelled" } };
    }
    let blockedLabel;
    let reason;
    let detail;
    const reply = await decidePermission(params, options, AbortSignal.any([decisions.signal, withdrawn]), seen, (label) => {
      blockedLabel = label;
    }, adapter.id, (code, check2, denialDetail) => {
      reason ??= code;
      detail ??= denialDetail;
      if (check2) result.fileContent = inspectFileContent(params.toolCall, options.cwd, check2);
    });
    const selected = reply.outcome;
    if (live && !signal.aborted && (selected.outcome !== "selected" || !params.options.some((x) => x.kind === "allow_once" && x.optionId === selected.optionId))) {
      events.deny(params.toolCall.toolCallId, params.toolCall.kind, blockedLabel, reason, detail);
    }
    return reply;
  });
  signal.throwIfAborted();
  const env = workerEnv(adapter.id, options);
  if (adapter.id === "claude") {
    if (!env.PATH) throw new TurnError("Claude requires the guarded worker PATH.");
    const { connectClaude } = await import("./claude-bridge.mjs");
    signal.throwIfAborted();
    const sdk = connectClaude(
      app,
      adapter.binary,
      options.cwd,
      env,
      signal,
      options.conversationId,
      options.model,
      options.effort,
      onDrift,
      reapTools,
      { AgentApp, invalidParams: (message) => RequestError.invalidParams(void 0, message) }
    );
    try {
      await drive(sdk.connection);
    } finally {
      sdk.connection.close();
      result.exitCode = await sdk.shutdown() ?? null;
    }
    if (result.exitCode !== 0 && result.status === "success") throw new TurnError("Claude SDK worker exited abnormally.");
    return;
  }
  if (adapter.id === "codex" && !env.PATH) throw new TurnError("Codex requires the guarded worker PATH.");
  const child = spawn2(adapter.binary, args, {
    cwd: options.cwd,
    env,
    detached: process.platform !== "win32"
  });
  const pid = child.pid;
  let closing = 0;
  let stdoutClosed = -1;
  let stdinFinished = -1;
  let exited = -1;
  child.stdout.once("close", () => {
    if (closing) stdoutClosed = Date.now() - closing;
  });
  child.stdin.once("finish", () => {
    if (closing) stdinFinished = Date.now() - closing;
  });
  child.once("exit", () => {
    if (closing) exited = Date.now() - closing;
  });
  let toolsReaped = true;
  if (pid && process.platform !== "win32") child.once("exit", () => {
    toolsReaped = reapTools(pid);
  });
  const closed = new Promise((done) => child.once("close", (code, childSignal) => {
    result.exitCode = code;
    result.signal = childSignal;
    done();
  }));
  child.stderr.resume();
  let spawnError;
  child.once("error", (error2) => {
    spawnError = error2;
  });
  const nativeStream = () => {
    const stream = ndJsonStream2(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));
    return adapter.id === "antigravity" ? checkPreviewFields(stream) : stream;
  };
  const connection = adapter.id === "codex" ? connectCodex(app, child, options.cwd, env.PATH, onDrift) : app.connect(nativeStream());
  let cleanupSignal;
  let closeAcknowledged = false;
  try {
    closeAcknowledged = await drive(connection);
  } catch (error2) {
    if (spawnError) throw new TurnError(`Could not launch the ${adapter.displayName} ACP worker.`);
    throw error2;
  } finally {
    closing = Date.now();
    const output = child.stdout instanceof Socket ? child.stdout : void 0;
    const before = output?.bytesRead ?? 0;
    try {
      cleanupSignal = await shutdown(child, closed, grace);
    } finally {
      connection.close();
    }
    if (process.env.FBE_ACP_DIAGNOSTICS === "1" || result.status === "success" && result.exitCode !== 0) {
      const drained = output ? output.bytesRead - before : -1;
      result.warnings.push(`ACP exit=${result.exitCode} signal=${result.signal ?? "none"} sent=${cleanupSignal ?? "none"} ack=${closeAcknowledged} stdinMs=${stdinFinished} stdoutMs=${stdoutClosed} exitMs=${exited} drained=${drained}`);
    }
    if (!toolsReaped) result.warnings.push("Could not confirm ACP tool process cleanup.");
  }
  if (!toolsReaped && result.status === "success") throw new TurnError("ACP tool cleanup failed. Review partial work.");
  if (result.exitCode !== 0 && result.status === "success") {
    if (!closeAcknowledged || result.exitCode !== null || !cleanupSignal || result.signal !== cleanupSignal) {
      throw new TurnError("The ACP worker exited abnormally. Review partial work.");
    }
    result.warnings.push(`The ACP session closed successfully, but the worker required ${cleanupSignal} during cleanup.`);
  }
  async function drive(connection2) {
    const { agent } = connection2;
    let closeAcknowledged2 = false;
    let stopTimer;
    const stop = () => {
      decisions.abort();
      if (live && result.conversationId) {
        void agent.notify("session/cancel", { sessionId: result.conversationId }).catch(() => {
        });
        stopTimer = setTimeout(() => connection2.close(), grace);
      } else {
        connection2.close();
      }
    };
    signal.addEventListener("abort", stop, { once: true });
    try {
      const { sessionId, config: config2, canClose } = await session(agent, options, events, signal);
      try {
        try {
          Object.assign(result, await configure(adapter.id, agent, sessionId, config2, options, signal));
          configured = true;
          signal.throwIfAborted();
          if (options.beforePrompt) {
            try {
              await options.beforePrompt({
                provider: adapter.id,
                conversationId: sessionId,
                model: result.model,
                effort: result.effort
              });
            } catch {
              delete result.model;
              delete result.effort;
              throw new TurnError("Could not verify and save the ACP configuration. No prompt sent.");
            }
          }
        } finally {
          events.emit({
            type: "init",
            conversationId: sessionId,
            cwd: options.cwd,
            model: signal.aborted ? void 0 : result.model,
            effort: signal.aborted ? void 0 : result.effort
          });
        }
        signal.throwIfAborted();
        live = true;
        const reply = await agent.request("session/prompt", {
          sessionId,
          prompt: [{ type: "text", text: options.prompt }]
        });
        events.complete(reply);
      } finally {
        live = false;
        configured = false;
        decisions.abort();
        if (canClose && !signal.aborted) {
          try {
            await agent.request("session/close", { sessionId }, {
              cancellationSignal: AbortSignal.timeout(grace),
              stopWaitingOnCancel: true
            });
            closeAcknowledged2 = true;
          } catch {
            result.warnings.push("Could not confirm session close. The worker was stopped.");
          }
        }
      }
      return closeAcknowledged2;
    } finally {
      signal.removeEventListener("abort", stop);
      clearTimeout(stopTimer);
    }
  }
}
async function runAcpTurn(adapter, options, onEvent) {
  const start = Date.now();
  const events = new TurnEvents(adapter.id, onEvent);
  const result = events.result;
  const timeout = options.timeoutSeconds ?? adapter.defaultTimeoutSeconds ?? 600;
  const grace = adapter.killGraceMs ?? 1500;
  const deadline = new AbortController();
  const drift = new AbortController();
  const signal = options.signal ? AbortSignal.any([deadline.signal, options.signal]) : deadline.signal;
  let timer;
  try {
    if (!Number.isFinite(timeout) || timeout <= 0 || timeout > 2147483) {
      throw new TurnError("Invalid ACP timeoutSeconds.");
    }
    timer = setTimeout(() => deadline.abort(), timeout * 1e3);
    const cwd = adapter.id === "claude" ? await realpath(options.cwd) : resolve7(options.cwd);
    await execute(
      adapter,
      { ...options, cwd },
      events,
      AbortSignal.any([signal, drift.signal]),
      grace,
      () => drift.abort()
    );
  } catch (error2) {
    result.status = "error";
    if (error2 instanceof RequestError && error2.code === -32e3) {
      result.status = "auth_required";
      result.authRequired = true;
      result.error = `${adapter.displayName} requires an existing authorized CLI session.`;
    } else if (error2 instanceof RequestError && error2.code === -32602) {
      result.error = `${adapter.displayName} rejected the ACP request parameters. Review settings and partial work.`;
    } else if (error2 instanceof RequestError && error2.code === -32601) {
      result.error = `${adapter.displayName} does not support the required ACP method.`;
    } else if (error2 instanceof TurnError) {
      result.error = error2.message;
    } else if (options.conversationId && !result.conversationId) {
      result.error = "Could not resume this ACP conversation. Retry or explicitly start a new one.";
    } else {
      result.error = `${adapter.displayName} ACP request failed or the worker disconnected. Review partial work.`;
    }
  } finally {
    clearTimeout(timer);
  }
  if (drift.signal.aborted) {
    delete result.model;
    delete result.effort;
    result.status = "error";
    result.error = "The ACP session settings changed. The turn was stopped. Review partial work.";
  } else if (signal.aborted) {
    result.status = options.signal?.aborted ? "cancelled" : "timeout";
    result.error = result.status === "cancelled" ? "Turn stopped." : "ACP turn timed out.";
  }
  return events.finish(start);
}
var init_acp3 = __esm({
  "src/acp/index.ts"() {
    "use strict";
    init_acp2();
    init_worker_env();
    init_codex();
    init_events();
    init_antigravity_input();
    init_permissions();
    init_settings();
    init_permissions();
  }
});

// src/cli/main.ts
import { accessSync as accessSync5, constants as constants6, realpathSync as realpathSync6 } from "node:fs";
import { delimiter as delimiter7, join as join15, resolve as resolve11 } from "node:path";
import { fileURLToPath } from "node:url";

// src/adapters/registry.ts
init_events();
import { basename as basename3, isAbsolute as isAbsolute8 } from "node:path";

// src/discovery/index.ts
init_grok_path();
init_versions();
import { execFile as execFile2 } from "node:child_process";
import { accessSync as accessSync3, constants as constants3, existsSync as existsSync2, realpathSync as realpathSync2, statSync as statSync3 } from "node:fs";
import { basename, delimiter as delimiter3, dirname as dirname2, isAbsolute as isAbsolute3, join as join3, resolve as resolve2 } from "node:path";
var DEFAULT_PROVIDER = "antigravity";
var NONE_AVAILABLE = "No supported ACP harnesses are available.";
var SEARCH_INCOMPLETE = "The check for available ACP harnesses did not finish in time.";
var UnavailableProvider = class extends Error {
};
var DISCOVERY_TIMEOUT_MS = 15e3;
var packageBin = "/usr/share/omarchy/bin";
var launcher2 = "/omarchy/agent-accounts/bin/";
function trustedPackageTool(name) {
  const file = join3(packageBin, name);
  try {
    const stat2 = statSync3(file);
    const target = realpathSync2(file);
    return stat2.isFile() && stat2.uid === 0 && !(stat2.mode & 18) && (target === file || target === join3("/usr/bin", name));
  } catch {
    return false;
  }
}
var checkOmarchy = async (binary, directory) => {
  if (process.platform !== "linux" || !trustedPackageTool("omarchy") || !trustedPackageTool("omarchy-default-agent") || !trustedPackageTool("omarchy-install-ai-cli")) return null;
  return new Promise((done) => {
    const path = [packageBin, "/usr/bin", ...directory ? [directory] : []].join(":");
    execFile2(join3(packageBin, "omarchy"), ["default", "agent", "--installed", binary], {
      cwd: "/",
      env: { PATH: path },
      timeout: 1200,
      killSignal: "SIGKILL",
      maxBuffer: 8192
    }, (error2, stdout, stderr) => {
      if (stdout.trim() || stderr.trim()) return done(null);
      done(!error2 ? true : error2.code === 1 && !error2.killed ? false : null);
    });
  });
};
function insideRepo(directory) {
  for (let dir = directory; dirname2(dir) !== dir; dir = dirname2(dir)) {
    if (existsSync2(join3(dir, ".git"))) return true;
  }
  return false;
}
function locate(binary, cwd, path) {
  const directories = isAbsolute3(binary) ? [dirname2(binary)] : path.split(delimiter3);
  for (const entry of directories) {
    const file = resolve2(cwd, entry, basename(binary));
    if (!isAbsolute3(entry) && existsSync2(resolve2(entry, basename(binary)))) return null;
    try {
      accessSync3(file, constants3.X_OK);
      if (!statSync3(file).isFile()) continue;
      const target = realpathSync2(file);
      if (!isAbsolute3(entry) || dirname2(file) === cwd || dirname2(target) === cwd || insideRepo(dirname2(file)) || insideRepo(dirname2(target))) return null;
      if (file.includes(launcher2) || target.includes(launcher2)) continue;
      return file;
    } catch {
    }
  }
}
async function detectInstallation(binary, cwd = process.cwd(), path = process.env.PATH ?? "", check2 = checkOmarchy) {
  const name = basename(binary);
  if (name !== "agy" && name !== "grok" && name !== "codex" && name !== "claude") return { installed: null, source: "path" };
  let file = locate(binary, cwd, path);
  if (binary === "grok" && file !== null) {
    const scoped = grokPath(path, cwd);
    if (cwd !== process.cwd() && scoped !== grokPath(path)) return { installed: null, source: "path" };
    if (scoped !== path) file = locate(binary, cwd, scoped);
  }
  if (file === null) return { installed: null, source: "path" };
  if (!isAbsolute3(binary)) {
    const installed = await check2(name, file && dirname2(file)).catch(() => null);
    if (installed === false || installed && file) return { installed, source: "omarchy" };
  }
  return { installed: Boolean(file), source: "path" };
}
function matchesRelease(provider, info) {
  if (!Object.hasOwn(SUPPORTED_VERSIONS, provider)) return false;
  const expectedBridge = provider === "codex" ? "local-app-server" : provider === "claude" ? "local-agent-sdk" : void 0;
  return isCliVersion(info.version) && info.acpBridge === expectedBridge;
}
function approvalRestrictions(provider) {
  if (provider === "codex") {
    return {
      approvalPolicy: "no-escalation",
      permissionNotice: "workspace-write with sandbox networking disabled: edits and commands, including builds and tests, may run without prompting. All permission requests are denied. Blocked actions cannot be approved or replayed."
    };
  }
}
async function inspectProvider(adapter, probe = detectInstallation, cwd = process.cwd(), signal) {
  try {
    const installation = await probe(adapter.binary, cwd);
    if (!installation.installed || signal?.aborted) return;
    const info = await adapter.checkAvailability({ cwd, signal });
    if (!info.available || info.status !== "available" || info.protocol !== "acp") return;
    if (info.provider !== adapter.id || info.binary !== adapter.binary || !matchesRelease(adapter.id, info)) return;
    return { adapter, info, installation };
  } catch {
    return;
  }
}
async function inspectProviders(registry2, probe, cwd = process.cwd(), exclude, signal) {
  const adapters = registry2.listAdapters().filter((a) => a.id !== exclude);
  const results = await Promise.all(adapters.map(({ id }) => inspectProvider(registry2.get(id), probe, cwd, signal)));
  return results.filter((result) => result !== void 0).map(({ adapter, info, installation }) => ({
    ...info,
    installation,
    provider: adapter.id,
    displayName: adapter.displayName,
    agentLabel: adapter.agentLabel,
    protocol: adapter.protocol,
    launch: adapter.launch,
    ...approvalRestrictions(adapter.id)
  }));
}
async function resolveProvider(registry2, provider = DEFAULT_PROVIDER, probe, cwd = process.cwd(), signal) {
  signal?.throwIfAborted();
  const deadline = AbortSignal.timeout(DISCOVERY_TIMEOUT_MS);
  const limit = signal ? AbortSignal.any([deadline, signal]) : deadline;
  const adapter = registry2.has(provider) ? registry2.get(provider) : void 0;
  const verified = adapter && await inspectProvider(adapter, probe, cwd, limit);
  signal?.throwIfAborted();
  if (verified) return verified;
  const available = await inspectProviders(registry2, probe, cwd, adapter?.id, limit);
  signal?.throwIfAborted();
  const names = available.map((info) => info.agentLabel);
  if (names.length) throw new UnavailableProvider(`Available ACP harnesses: ${names.join(", ")}.`);
  throw new UnavailableProvider(deadline.aborted ? SEARCH_INCOMPLETE : NONE_AVAILABLE);
}
async function selectProvider(registry2, provider, probe, cwd, signal) {
  return (await resolveProvider(registry2, provider, probe, cwd, signal)).adapter;
}
async function listProviderModels(registry2, provider, probe, signal) {
  const { adapter, info } = await resolveProvider(registry2, provider, probe, void 0, signal);
  return { adapter, models: await adapter.listModels(info, signal) };
}

// src/adapters/registry.ts
init_antigravity();
init_claude();
init_codex2();
init_grok();
init_grok_path();
init_types2();
init_claude();
init_codex2();
init_grok();
init_versions();
var PLANNED_PROVIDERS = [];
var approved = /* @__PURE__ */ new Map([
  ["antigravity", new AntigravityAdapter()],
  ["grok", new GrokAdapter()],
  ["codex", new CodexAdapter()],
  ["claude", new ClaudeAdapter()]
]);
var InvalidAgentLabelError = class extends Error {
  provider;
  agentLabel;
  constructor(provider, agentLabel) {
    super(
      `Harness provider '${provider}' must define a valid bracketed agentLabel such as '[Antigravity]'; received ${JSON.stringify(agentLabel)}.`
    );
    this.name = "InvalidAgentLabelError";
    this.provider = provider;
    this.agentLabel = agentLabel;
  }
};
var PlannedProviderError = class extends Error {
  provider;
  plannedInfo;
  constructor(plannedInfo) {
    super("Requested ACP harness is unavailable.");
    this.name = "PlannedProviderError";
    this.provider = plannedInfo.id;
    this.plannedInfo = plannedInfo;
  }
};
var UnknownProviderError = class extends Error {
  provider;
  constructor(provider, _registered, _planned) {
    super("Requested ACP harness is unavailable.");
    this.name = "UnknownProviderError";
    this.provider = provider;
  }
};
function assertAcpAdapter(adapter) {
  if (!isValidAgentLabel(adapter.agentLabel)) {
    throw new InvalidAgentLabelError(adapter.id, adapter.agentLabel);
  }
  if (adapter.protocol !== "acp") {
    throw new Error(`Harness '${adapter.id}' requires the ACP protocol.`);
  }
  const expected = approved.get(adapter.id);
  if (!expected) {
    throw new Error(`Harness '${adapter.id}' has no approved ACP integration.`);
  }
  if (adapter.agentLabel !== expected.agentLabel) {
    throw new Error(`${expected.displayName} requires the exact agentLabel '${expected.agentLabel}'.`);
  }
  const launch = adapter.launch;
  if (launch?.command !== expected.launch.command || typeof adapter.binary !== "string" || adapter.binary !== launch.command && (!isAbsolute8(adapter.binary) || basename3(adapter.binary) !== launch.command) || !Array.isArray(launch.args) || launch.args.length !== expected.launch.args.length || expected.launch.args.some((arg, index) => launch.args[index] !== arg)) {
    const command = [expected.launch.command, ...expected.launch.args].join(" ");
    throw new Error(`${expected.displayName} requires the official ACP launch '${command}'.`);
  }
}
var HarnessRegistry = class {
  adapters = /* @__PURE__ */ new Map();
  planned = /* @__PURE__ */ new Map();
  constructor(initialAdapters = [], plannedProviders = PLANNED_PROVIDERS) {
    for (const info of plannedProviders) {
      if (!isValidAgentLabel(info.agentLabel)) {
        throw new InvalidAgentLabelError(info.id, info.agentLabel);
      }
      this.planned.set(info.id.toLowerCase(), info);
    }
    for (const adapter of initialAdapters) {
      this.register(adapter);
    }
  }
  register(adapter) {
    assertAcpAdapter(adapter);
    const key = adapter.id.toLowerCase();
    this.adapters.set(key, adapter);
    this.planned.delete(key);
  }
  has(id) {
    return this.adapters.has(id.toLowerCase());
  }
  get(id) {
    const key = id.toLowerCase();
    const adapter = this.adapters.get(key);
    if (adapter) {
      if (adapter.id !== key) throw new Error("ACP provider changed after registration.");
      assertAcpAdapter(adapter);
      return adapter;
    }
    const plannedInfo = this.planned.get(key);
    if (plannedInfo) {
      throw new PlannedProviderError(plannedInfo);
    }
    throw new UnknownProviderError(id);
  }
  async run(provider, options, onEvent) {
    const start = Date.now();
    const adapter = this.get(provider);
    const { signal } = options;
    const incoming = options.extraEnv?.PATH ?? process.env.PATH ?? "";
    const path = adapter.binary === "grok" ? grokPath(incoming, options.cwd) : incoming;
    const fail = () => {
      const events = new TurnEvents(adapter.id, onEvent);
      events.result.status = signal?.aborted ? "cancelled" : "error";
      events.result.error = signal?.aborted ? "Turn stopped." : "Could not verify the requested ACP launch.";
      return events.finish(start);
    };
    if (signal?.aborted) return fail();
    const binary = adapter.binary;
    if (!isAbsolute8(binary) && !(await detectInstallation(binary, options.cwd, incoming)).installed) {
      return fail();
    }
    const info = await adapter.checkAvailability({ path, cwd: options.cwd, signal });
    if (signal?.aborted || !info.available || info.status !== "available" || info.protocol !== "acp" || !matchesRelease(adapter.id, info) || info.provider !== adapter.id || info.binary !== binary || !info.resolvedPath || !isAbsolute8(info.resolvedPath)) return fail();
    const { runAcpTurn: runAcpTurn2 } = await Promise.resolve().then(() => (init_acp3(), acp_exports));
    if (this.get(provider) !== adapter || adapter.binary !== binary) return fail();
    const worker = Object.create(adapter, { binary: { value: info.resolvedPath } });
    assertAcpAdapter(worker);
    return runAcpTurn2(worker, { ...options, extraEnv: { ...options.extraEnv, PATH: path } }, onEvent);
  }
  listAdapters() {
    return Array.from(this.adapters.values());
  }
  listPlanned() {
    return Array.from(this.planned.values());
  }
  listAllProviders(probe) {
    return inspectProviders(this, probe);
  }
};
function createDefaultRegistry(antigravityOptions, grokOptions, codexOptions, claudeOptions) {
  return new HarnessRegistry([
    new AntigravityAdapter(antigravityOptions),
    new GrokAdapter(grokOptions),
    new CodexAdapter(codexOptions),
    ...claudeOptions || process.env.FBE_EXPERIMENTAL_CLAUDE === "1" ? [new ClaudeAdapter(claudeOptions)] : []
  ]);
}

// src/git-guard/index.ts
init_policy();

// src/git-guard/shim.ts
init_policy();
import { createHash as createHash2 } from "node:crypto";
import { chmod, mkdtemp, readFile, realpath as realpath2, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter as delimiter4, join as join7, resolve as resolve8 } from "node:path";
var SAFE_PROBE = "factory-safe-probe";
var KNOWN_EXTRA_GIT_SUBCOMMANDS = [
  "init",
  "clone",
  "submodule",
  "lfs",
  "gc",
  "prune",
  "repack",
  "bisect",
  "bundle",
  "maintenance",
  "sparse-checkout",
  "rerere",
  "daemon",
  "instaweb",
  "pack-objects",
  "pack-refs",
  "write-tree",
  "read-tree",
  "update-index",
  "checkout-index",
  "credential",
  "hook",
  "bugreport",
  "diagnose",
  "backfill",
  "replay",
  "scalar"
];
function buildShimScript(params) {
  const knownCommands = /* @__PURE__ */ new Set([
    ...BLOCKED_GIT_SUBCOMMANDS,
    ...KNOWN_EXTRA_GIT_SUBCOMMANDS,
    "config",
    SAFE_PROBE
  ]);
  const blockedSubcommands = params.blockedSubcommands.map((s) => s.toLowerCase()).filter(
    (cmd) => knownCommands.has(cmd) || isAllowedGitCommand(cmd, [], /* @__PURE__ */ new Set())
  );
  const configJson = JSON.stringify({
    binDir: params.binDir,
    auditLogPath: params.auditLogPath,
    blockedSubcommands,
    knownCommands: [...knownCommands, ...blockedSubcommands],
    safeProbe: SAFE_PROBE,
    globalFlagsWithValue: [...GIT_GLOBAL_FLAGS_WITH_VALUE],
    realGitPath: params.realGitPath ?? null,
    protectedRepoRoot: params.protectedRepoRoot ?? null,
    protectedGitCommonDir: params.protectedGitCommonDir ?? null
  });
  return `#!/usr/bin/env node
import { accessSync, appendFileSync, constants, existsSync, readFileSync, realpathSync, statSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const CONFIG = ${configJson};
const TEMP_ROOT = (() => {
  try { return realpathSync(tmpdir()); } catch { return resolve(tmpdir()); }
})();
const BLOCKED = new Set(CONFIG.blockedSubcommands);
const KNOWN = new Set(CONFIG.knownCommands);
const VALUE_FLAGS = new Set(CONFIG.globalFlagsWithValue);
const isAllowedGitCommand = ${isAllowedGitCommand.toString()};

function parseConfigEntry(raw) {
  const eqIdx = raw.indexOf('=');
  if (eqIdx === -1) return { key: raw.trim().toLowerCase(), value: 'true' };
  return { key: raw.slice(0, eqIdx).trim().toLowerCase(), value: raw.slice(eqIdx + 1) };
}

function aliasTargetsBlocked(aliasValue) {
  const trimmed = aliasValue.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('!')) {
    const shellBody = trimmed.slice(1);
    for (const cmd of BLOCKED) {
      const escaped = cmd.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
      const re = new RegExp('\\\\bgit\\\\b[^\\\\n;|&]*\\\\b' + escaped + '\\\\b', 'i');
      if (re.test(shellBody)) return cmd;
    }
    return null;
  }
  const firstWord = trimmed.split(/\\s+/)[0]?.toLowerCase();
  return firstWord && BLOCKED.has(firstWord) ? firstWord : null;
}

function resolveNearestReal(inputPath) {
  let current = resolve(inputPath);
  const tail = [];
  for (let depth = 0; depth < 64; depth += 1) {
    if (existsSync(current)) {
      try {
        const real = realpathSync(current);
        return tail.length ? join(real, ...tail.reverse()) : real;
      } catch {
        return resolve(inputPath);
      }
    }
    const parent = dirname(current);
    if (parent === current) break;
    tail.push(current.slice(parent.length).replace(/^[/\\\\]+/, ''));
    current = parent;
  }
  return resolve(inputPath);
}

function isWithin(root, candidate) {
  if (!root || !candidate) return false;
  const rel = relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel));
}

function readGitdirFile(filePath) {
  try {
    const st = statSync(filePath);
    if (!st.isFile()) return null;
    const text = readFileSync(filePath, 'utf8');
    const match = /^gitdir:\\s*(.+)\\s*$/m.exec(text);
    if (!match) return null;
    return resolveNearestReal(resolve(dirname(filePath), match[1].trim()));
  } catch {
    return null;
  }
}

function readGitdirLink(dir) {
  let current = dir;
  for (let depth = 0; depth < 32; depth += 1) {
    const dotGit = join(current, '.git');
    if (existsSync(dotGit)) {
      const linked = readGitdirFile(dotGit);
      return linked ?? resolveNearestReal(dotGit);
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function touchesProtected(candidatePath) {
  const real = resolveNearestReal(candidatePath);
  if (isWithin(CONFIG.protectedRepoRoot, real)) return true;
  if (CONFIG.protectedGitCommonDir && isWithin(CONFIG.protectedGitCommonDir, real)) return true;
  return false;
}

function touchesProtectedWithGitdir(candidatePath) {
  if (touchesProtected(candidatePath)) return true;
  const linked = readGitdirFile(resolveNearestReal(candidatePath));
  if (linked && touchesProtected(linked)) return true;
  return false;
}

function isIsolatedTempPath(candidatePath) {
  if (touchesProtectedWithGitdir(candidatePath)) return false;
  return isWithin(TEMP_ROOT, resolveNearestReal(candidatePath));
}

function inspectArgs(argv) {
  const configs = [];
  let effectiveCwd = process.cwd();
  const explicitRawPaths = [];
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--') return null;
    if (!arg.startsWith('-') || arg === '-') {
      const sub = arg.toLowerCase();
      const subArgs = argv.slice(i + 1);
      let blockedTarget = null;
      for (const cfg of configs) {
        if (cfg.key === 'alias.' + sub) {
          const target = aliasTargetsBlocked(cfg.value);
          if (target) {
            blockedTarget = target;
            break;
          }
        }
      }
      if (!blockedTarget) {
        blockedTarget = isAllowedGitCommand(sub, subArgs, BLOCKED) ? null : sub;
      }
      return blockedTarget
        ? { target: blockedTarget, sub, subArgs, effectiveCwd, explicitRawPaths }
        : null;
    }

    if (arg.startsWith('-C') && arg.length > 2) {
      effectiveCwd = resolve(effectiveCwd, arg.slice(2));
      i += 1;
      continue;
    }
    if (arg.startsWith('-c') && arg.length > 2) {
      configs.push(parseConfigEntry(arg.slice(2)));
      i += 1;
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      const flag = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      if (flag === '--config-env') configs.push(parseConfigEntry(val));
      if (flag === '--git-dir' || flag === '--work-tree') {
        explicitRawPaths.push(val);
      }
      i += 1;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const nextVal = argv[i + 1];
      if (nextVal !== undefined) {
        if (arg === '-C') effectiveCwd = resolve(effectiveCwd, nextVal);
        if (arg === '-c' || arg === '--config-env') configs.push(parseConfigEntry(nextVal));
        if (arg === '--git-dir' || arg === '--work-tree') {
          explicitRawPaths.push(nextVal);
        }
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }
    i += 1;
  }
  return null;
}

function targetsProtectedRepo(match) {
  if (!CONFIG.protectedRepoRoot) return true;
  if (match.target === CONFIG.safeProbe) return true;
  // Never exempt remote-mutating verbs even when invoked from a temp directory.
  if (match.sub === 'push' || match.target === 'push' || match.sub === 'send-email' || match.target === 'send-email') {
    return true;
  }
  // Never exempt global/system git config mutations or --file targeting outside TEMP_ROOT.
  if (match.sub === 'config' || match.target === 'config') {
    for (let j = 0; j < match.subArgs.length; j += 1) {
      const tok = match.subArgs[j];
      if (tok === '--') break;
      if (tok === '--global' || tok === '--system') return true;
      if (tok === '-f' || tok === '--file') {
        const nextVal = match.subArgs[++j];
        if (!nextVal || !isIsolatedTempPath(resolve(match.effectiveCwd, nextVal))) return true;
      } else if (tok.startsWith('--file=')) {
        if (!isIsolatedTempPath(resolve(match.effectiveCwd, tok.slice('--file='.length)))) return true;
      }
    }
  }

  for (const envKey of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) {
    const val = process.env[envKey];
    if (val && !isIsolatedTempPath(resolve(match.effectiveCwd, val))) return true;
  }
  // Git applies all -C flags before resolving relative --git-dir / --work-tree paths.
  for (const rawPath of match.explicitRawPaths) {
    if (!isIsolatedTempPath(resolve(match.effectiveCwd, rawPath))) return true;
  }

  // Handle 'git init <dir>' and 'git clone <src> <dir>' invoked from inside the
  // protected repo (e.g. a test suite spawning a fixture repo in TEMP_ROOT).
  if (match.sub === 'init' || match.sub === 'clone') {
    const positionals = [];
    let afterDoubleDash = false;
    const valueOpts = match.sub === 'init'
      ? new Set(['-b', '--initial-branch', '--template', '--separate-git-dir', '--object-format', '--ref-format'])
      : new Set([
          '-b', '--branch', '-o', '--origin', '--depth', '--shallow-since', '--shallow-exclude',
          '--reference', '--reference-if-able', '--separate-git-dir', '-u', '--upload-pack',
          '-c', '--config', '--template', '-j', '--jobs', '--filter', '--server-option',
          '--bundle-uri', '--ref-format', '--revision', '--object-format',
        ]);
    const pathOpts = new Set(['--separate-git-dir', '--reference', '--reference-if-able']);
    for (let j = 0; j < match.subArgs.length; j += 1) {
      const tok = match.subArgs[j];
      if (afterDoubleDash) { positionals.push(tok); continue; }
      if (tok === '--') { afterDoubleDash = true; continue; }
      if (tok.startsWith('-')) {
        const eq = tok.indexOf('=');
        if (eq !== -1) {
          const flag = tok.slice(0, eq);
          const val = tok.slice(eq + 1);
          if (pathOpts.has(flag) && !isIsolatedTempPath(resolve(match.effectiveCwd, val))) return true;
          continue;
        }
        if (valueOpts.has(tok)) {
          const nextVal = match.subArgs[++j];
          if (pathOpts.has(tok) && (!nextVal || !isIsolatedTempPath(resolve(match.effectiveCwd, nextVal)))) {
            return true;
          }
        }
        continue;
      }
      positionals.push(tok);
    }
    const destArg = match.sub === 'init'
      ? positionals[0]
      : (positionals.length >= 2 ? positionals[1] : undefined);
    if (destArg) {
      return !isIsolatedTempPath(resolve(match.effectiveCwd, destArg));
    }
  }

  if (!isIsolatedTempPath(match.effectiveCwd)) return true;
  const linkedGitDir = readGitdirLink(resolveNearestReal(match.effectiveCwd));
  if (linkedGitDir && !isIsolatedTempPath(linkedGitDir)) return true;
  return false;
}

function findRealGit() {
  if (CONFIG.realGitPath) return CONFIG.realGitPath;
  const shimDirResolved = resolve(CONFIG.binDir);
  const pathEntries = (process.env.PATH || '').split(delimiter);
  for (const entry of pathEntries) {
    if (!entry) continue;
    if (resolve(entry) === shimDirResolved) continue;
    const candidate = join(entry, 'git');
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // continue searching
    }
  }
  return '/usr/bin/git';
}

const argv = process.argv.slice(2);
const match = inspectArgs(argv);
const target = match && targetsProtectedRepo(match) ? match.target : null;

if (target !== null) {
  const subcommand = KNOWN.has(target) ? target : 'unknown';
  const reason = '[factory-external-acp] Blocked git ' + subcommand +
    ': third-party harnesses run edit-only; leave changes in the working tree for Droid to review and commit.';
  try {
    const isProbe = BLOCKED.has(CONFIG.safeProbe) && argv.length === 1 && argv[0] === CONFIG.safeProbe;
    const entry = JSON.stringify({
      timestamp: new Date().toISOString(),
      subcommand,
      blockedTarget: subcommand,
      argv: [],
      cwd: '',
      probeCwdDigest: isProbe ? createHash('sha256').update(CONFIG.binDir).update(process.cwd()).digest('hex') : undefined,
      reason,
    });
    appendFileSync(CONFIG.auditLogPath, entry + '\\n', 'utf8');
  } catch {
    // Do not prevent blocking if audit log cannot be written.
  }
  try {
    // An immediate exit can discard asynchronous writes to a pipe.
    writeSync(2, reason.slice(0, 255) + '\\n');
  } catch {
    // A missing or unwritable stderr must not change the denial status.
  }
  process.exit(126);
}

const realGit = findRealGit();
const shimDirResolved = resolve(CONFIG.binDir);
const filteredPath = (process.env.PATH || '')
  .split(delimiter)
  .filter((entry) => entry && resolve(entry) !== shimDirResolved)
  .join(delimiter);

const res = spawnSync(realGit, argv, {
  stdio: 'inherit',
  env: { ...process.env, PATH: filteredPath },
});

if (res.error) {
  process.stderr.write('[factory-external-acp] Failed to invoke real git.\\n');
  process.exit(127);
}
if (res.signal) {
  process.kill(process.pid, res.signal);
}
process.exit(res.status ?? 0);
`;
}
async function createGitGuardShim(options = {}) {
  const rootDir = await mkdtemp(
    join7(tmpdir(), options.tempDirPrefix ?? "fbe-git-guard-")
  );
  const binDir = join7(rootDir, "bin");
  const shimPath = join7(binDir, "git");
  const auditLogPath = join7(rootDir, "blocked-git.jsonl");
  const { mkdir: mkdir3 } = await import("node:fs/promises");
  await mkdir3(binDir, { recursive: true });
  const resolveOptPath = async (p) => {
    if (!p) return null;
    try {
      return await realpath2(p);
    } catch {
      return resolve8(p);
    }
  };
  const [protectedRepoRoot, protectedGitCommonDir] = await Promise.all([
    resolveOptPath(options.protectedRepoRoot),
    resolveOptPath(options.protectedGitCommonDir)
  ]);
  const script = buildShimScript({
    binDir,
    auditLogPath,
    blockedSubcommands: options.blockedSubcommands ?? BLOCKED_GIT_SUBCOMMANDS,
    realGitPath: options.realGitPath,
    protectedRepoRoot,
    protectedGitCommonDir
  });
  await writeFile(shimPath, script, { encoding: "utf8", mode: 493 });
  await chmod(shimPath, 493);
  let cleaned = false;
  return {
    binDir,
    shimPath,
    auditLogPath,
    buildEnv(baseEnv = process.env) {
      const currentPath = baseEnv.PATH ?? "";
      const pathEntries = currentPath.split(delimiter4).filter((entry) => entry && entry !== binDir);
      return {
        ...baseEnv,
        PATH: [binDir, ...pathEntries].join(delimiter4)
      };
    },
    async readBlockedAttempts(expectedProbeCwd) {
      try {
        const raw = await readFile(auditLogPath, "utf8");
        const attempts = [];
        for (const line of raw.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const { probeCwdDigest, ...attempt } = JSON.parse(trimmed);
            if (expectedProbeCwd && attempt.subcommand === SAFE_PROBE && probeCwdDigest === createHash2("sha256").update(binDir).update(expectedProbeCwd).digest("hex")) {
              attempt.cwd = expectedProbeCwd;
            }
            attempts.push(attempt);
          } catch {
          }
        }
        return attempts;
      } catch (err) {
        if (err.code === "ENOENT") {
          return [];
        }
        throw err;
      }
    },
    async cleanup() {
      if (cleaned) return;
      cleaned = true;
      await rm(rootDir, { recursive: true, force: true });
    }
  };
}
async function withGitGuard(fn, options) {
  const guard = await createGitGuardShim(options);
  try {
    return await fn(guard);
  } finally {
    await guard.cleanup();
  }
}

// src/git-guard/audit.ts
init_policy();
import { execFile as execFile5 } from "node:child_process";
import { createHash as createHash3 } from "node:crypto";
import { accessSync as accessSync4, constants as constants5, realpathSync as realpathSync5 } from "node:fs";
import { delimiter as delimiter5, join as join8, resolve as resolve9 } from "node:path";
import { promisify as promisify4 } from "node:util";
var execFileAsync = promisify4(execFile5);
function resolveRealGitBinary() {
  const pathEntries = (process.env.PATH ?? "").split(delimiter5);
  for (const dir of pathEntries) {
    if (!dir) continue;
    if (dir.includes("fbe-git-guard-")) continue;
    const candidate = join8(dir, "git");
    try {
      accessSync4(candidate, constants5.X_OK);
      return candidate;
    } catch {
    }
  }
  return "/usr/bin/git";
}
async function runGit(cwd, args) {
  const gitBin = resolveRealGitBinary();
  try {
    const { stdout, stderr } = await execFileAsync(gitBin, [...args], {
      cwd,
      maxBuffer: 10 * 1024 * 1024
    });
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err;
    return {
      ok: false,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? ""
    };
  }
}
async function getCurrentBranch(cwd) {
  const sym = await runGit(cwd, ["symbolic-ref", "--short", "HEAD"]);
  if (sym.ok && sym.stdout.trim()) {
    return sym.stdout.trim();
  }
  const rev = await runGit(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
  if (rev.ok && rev.stdout.trim()) {
    return rev.stdout.trim();
  }
  return null;
}
async function getCurrentHead(cwd) {
  const head = await runGit(cwd, ["rev-parse", "--verify", "HEAD"]);
  if (head.ok && head.stdout.trim()) {
    return head.stdout.trim();
  }
  return null;
}
function safeRealpath(target) {
  try {
    return realpathSync5(target);
  } catch {
    return resolve9(target);
  }
}
async function getSiblingWorktreeBranches(cwd, repoRoot) {
  const res = await runGit(cwd, ["worktree", "list", "--porcelain"]);
  if (!res.ok || !res.stdout.trim()) return [];
  const currentRoot = safeRealpath(repoRoot ?? cwd);
  const excluded = /* @__PURE__ */ new Set();
  let blockPath = null;
  let blockBranch = null;
  const flush = () => {
    if (blockPath && blockBranch && safeRealpath(blockPath) !== currentRoot) {
      excluded.add(blockBranch);
    }
    blockPath = null;
    blockBranch = null;
  };
  for (const rawLine of res.stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      continue;
    }
    if (line.startsWith("worktree ")) {
      blockPath = line.slice("worktree ".length).trim();
    } else if (line.startsWith("branch ")) {
      blockBranch = line.slice("branch ".length).trim();
    }
  }
  flush();
  return [...excluded];
}
async function getRefDigest(cwd, excludedRefs = []) {
  const refs = await runGit(cwd, ["for-each-ref", "--format=%(refname)%00%(objectname)%00%(symref)"]);
  if (!refs.ok) return null;
  if (excludedRefs.length === 0) {
    return createHash3("sha256").update(refs.stdout).digest("hex");
  }
  const skip = new Set(excludedRefs);
  const filtered = refs.stdout.split("\n").filter((line) => {
    if (!line) return false;
    const sepIdx = line.indexOf("\0");
    const refName = sepIdx === -1 ? line : line.slice(0, sepIdx);
    return !skip.has(refName);
  }).join("\n");
  return createHash3("sha256").update(filtered ? `${filtered}
` : "").digest("hex");
}
function parsePorcelainStatus(output) {
  const changedSet = /* @__PURE__ */ new Set();
  const stagedFiles = [];
  const unstagedFiles = [];
  const untrackedFiles = [];
  for (const rawLine of output.split(/\r?\n/)) {
    if (!rawLine || rawLine.length < 4) continue;
    const x = rawLine[0];
    const y = rawLine[1];
    let filePath = rawLine.slice(3).trim();
    const renameIdx = filePath.indexOf(" -> ");
    if (renameIdx !== -1) {
      filePath = filePath.slice(renameIdx + 4);
    }
    if (!filePath) continue;
    changedSet.add(filePath);
    if (x === "?" && y === "?") {
      untrackedFiles.push(filePath);
    } else {
      if (x !== " " && x !== "?") stagedFiles.push(filePath);
      if (y !== " " && y !== "?") unstagedFiles.push(filePath);
    }
  }
  return {
    changedFiles: Array.from(changedSet),
    stagedFiles,
    unstagedFiles,
    untrackedFiles
  };
}
async function collectDiffStat(cwd, files) {
  const scoped = files && files.length > 0 ? ["--", ...files.slice(0, 200)] : [];
  const prefix = scoped.length > 0 ? ["--literal-pathspecs", "diff"] : ["diff"];
  const [unstaged, staged] = await Promise.all([
    runGit(cwd, [...prefix, "--stat", ...scoped]),
    runGit(cwd, [...prefix, "--cached", "--stat", ...scoped])
  ]);
  const parts = [];
  if (staged.ok && staged.stdout.trim()) {
    parts.push(`[staged]
${staged.stdout.trim()}`);
  }
  if (unstaged.ok && unstaged.stdout.trim()) {
    parts.push(unstaged.stdout.trim());
  }
  return parts.join("\n");
}
async function inspectCommits(cwd, revRange, maxCount = 20) {
  const logRes = await runGit(cwd, [
    "log",
    "-n",
    String(maxCount),
    "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x1e",
    revRange
  ]);
  if (!logRes.ok || !logRes.stdout.trim()) {
    return [];
  }
  const commits = [];
  for (const record2 of logRes.stdout.split("")) {
    const trimmed = record2.trim();
    if (!trimmed) continue;
    const parts = trimmed.split("\0");
    const hash2 = parts[0]?.trim() ?? "";
    const authorName = parts[1]?.trim() ?? "";
    const authorEmail = parts[2]?.trim() ?? "";
    const committerName = parts[3]?.trim() ?? "";
    const committerEmail = parts[4]?.trim() ?? "";
    const message = parts[5]?.trim() ?? "";
    if (!hash2) continue;
    const identities = `Authored-by: ${authorName} <${authorEmail}>
Committed-by: ${committerName} <${committerEmail}>`;
    const findings = [
      ...findForbiddenAttribution(identities).map((f) => ({ ...f, line: f.line.split(":", 1)[0] })),
      ...findForbiddenAttribution(message)
    ];
    commits.push({
      hash: hash2,
      authorName,
      authorEmail,
      message,
      attributionFindings: findings
    });
  }
  return commits;
}
async function capturePreRunGitSnapshot(cwd) {
  const inside = await runGit(cwd, ["rev-parse", "--is-inside-work-tree"]);
  if (!inside.ok || inside.stdout.trim() !== "true") {
    return {
      isGitRepo: false,
      repoRoot: null,
      headBefore: null,
      branchBefore: null,
      dirtyBefore: false
    };
  }
  const [rootRes, commonRes, headBefore, branchBefore, statusRes] = await Promise.all([
    runGit(cwd, ["rev-parse", "--show-toplevel"]),
    runGit(cwd, ["rev-parse", "--git-common-dir"]),
    getCurrentHead(cwd),
    getCurrentBranch(cwd),
    runGit(cwd, ["status", "--porcelain"])
  ]);
  const repoRoot = rootRes.ok ? rootRes.stdout.trim() : null;
  const siblingWorktreeRefs = await getSiblingWorktreeBranches(cwd, repoRoot);
  const refsBefore = await getRefDigest(cwd, siblingWorktreeRefs);
  return {
    isGitRepo: true,
    repoRoot,
    gitCommonDir: commonRes.ok && commonRes.stdout.trim() ? resolve9(cwd, commonRes.stdout.trim()) : null,
    headBefore,
    branchBefore,
    refsBefore,
    siblingWorktreeRefs,
    dirtyBefore: statusRes.ok && statusRes.stdout.trim().length > 0
  };
}
async function capturePostRunGitAudit(cwd, before, blockedGitCommands = []) {
  if (!before.isGitRepo) {
    return {
      isGitRepo: false,
      repoRoot: null,
      headBefore: null,
      headAfter: null,
      branchBefore: null,
      branchAfter: null,
      dirtyBefore: false,
      headChanged: false,
      refsChanged: false,
      policyViolation: false,
      changedFiles: [],
      diffStat: "",
      blockedGitCommands,
      unauthorizedCommits: [],
      attributionFindings: []
    };
  }
  const [headAfter, branchAfter, statusRes, diffStat] = await Promise.all([
    getCurrentHead(cwd),
    getCurrentBranch(cwd),
    runGit(cwd, ["status", "--porcelain"]),
    collectDiffStat(cwd)
  ]);
  const refsAfter = await getRefDigest(cwd, before.siblingWorktreeRefs ?? []);
  const parsedStatus = parsePorcelainStatus(statusRes.ok ? statusRes.stdout : "");
  const headChanged = before.headBefore !== headAfter;
  const refsChanged = before.refsBefore !== void 0 && before.refsBefore !== refsAfter;
  const policyViolation = headChanged || before.branchBefore !== branchAfter || refsChanged;
  let unauthorizedCommits = [];
  if (headChanged && headAfter) {
    const revRange = before.headBefore ? `${before.headBefore}..${headAfter}` : headAfter;
    unauthorizedCommits = await inspectCommits(cwd, revRange);
  }
  const attributionFindings = unauthorizedCommits.flatMap(
    (c) => c.attributionFindings
  );
  return {
    isGitRepo: true,
    repoRoot: before.repoRoot,
    headBefore: before.headBefore,
    headAfter,
    branchBefore: before.branchBefore,
    branchAfter,
    dirtyBefore: before.dirtyBefore,
    headChanged,
    refsChanged,
    // Two failed reads also compare equal. Only accept a missing HEAD on
    // a named, unborn branch when both successful scans found no refs.
    refsVerified: !!before.branchBefore && !!branchAfter && !!before.refsBefore && !!refsAfter && (!!before.headBefore && !!headAfter || !before.headBefore && !headAfter && before.refsBefore === refsAfter && refsAfter === createHash3("sha256").digest("hex")),
    policyViolation,
    changedFiles: parsedStatus.changedFiles,
    diffStat,
    blockedGitCommands,
    unauthorizedCommits,
    attributionFindings
  };
}
async function auditRepoForDroidCommit(cwd, recentCommitsToScan = 5) {
  const snapshot3 = await capturePreRunGitSnapshot(cwd);
  if (!snapshot3.isGitRepo) {
    return {
      isGitRepo: false,
      repoRoot: null,
      branch: null,
      head: null,
      readyToCommit: false,
      hasChanges: false,
      changedFiles: [],
      stagedFiles: [],
      unstagedFiles: [],
      untrackedFiles: [],
      diffStat: "",
      recentCommitFindings: [],
      summary: "Directory is not a git repository."
    };
  }
  const [statusRes, diffStat] = await Promise.all([
    runGit(cwd, ["status", "--porcelain"]),
    collectDiffStat(cwd)
  ]);
  const parsed = parsePorcelainStatus(statusRes.ok ? statusRes.stdout : "");
  let recentCommitFindings = [];
  if (snapshot3.headBefore && recentCommitsToScan > 0) {
    const recent = await inspectCommits(
      cwd,
      snapshot3.headBefore,
      recentCommitsToScan
    );
    recentCommitFindings = recent.filter((c) => c.attributionFindings.length > 0);
  }
  const hasChanges = parsed.changedFiles.length > 0;
  const readyToCommit = hasChanges && recentCommitFindings.length === 0;
  let summary;
  if (recentCommitFindings.length > 0) {
    summary = `Found ${recentCommitFindings.length} recent commit(s) containing forbidden third-party attribution. Inspect before proceeding.`;
  } else if (!hasChanges) {
    summary = "Working tree is clean; nothing to commit.";
  } else {
    summary = `Ready for Droid to review and commit ${parsed.changedFiles.length} changed file(s) on branch '${snapshot3.branchBefore ?? "HEAD"}'.`;
  }
  return {
    isGitRepo: true,
    repoRoot: snapshot3.repoRoot,
    branch: snapshot3.branchBefore,
    head: snapshot3.headBefore,
    readyToCommit,
    hasChanges,
    changedFiles: parsed.changedFiles,
    stagedFiles: parsed.stagedFiles,
    unstagedFiles: parsed.unstagedFiles,
    untrackedFiles: parsed.untrackedFiles,
    diffStat,
    recentCommitFindings,
    summary
  };
}

// src/runner/run-store.ts
init_types2();
init_diagnostics();
import { createHash as createHash5, randomUUID as randomUUID2 } from "node:crypto";
import {
  appendFile,
  mkdir,
  readdir,
  readFile as readFile2,
  realpath as realpath3,
  rename,
  unlink,
  writeFile as writeFile2
} from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { join as join9 } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// src/runner/selection.ts
init_zod();
init_types2();
import { createHash as createHash4 } from "node:crypto";
var digest = (value) => createHash4("sha256").update(JSON.stringify(value)).digest("hex");
var hash = external_exports.string().regex(/^[a-f0-9]{64}$/);
var selectionSchema = external_exports.object({
  version: external_exports.literal(1),
  previous: hash,
  revision: hash.optional()
}).strict();
function merge2(values2) {
  const settings = {};
  for (const key of ["model", "effort"]) {
    const bound = new Set(values2.map((s) => s[key]).filter(Boolean));
    if (bound.size > 1) throw new Error("Cannot verify conflicting model or effort history.");
    settings[key] = bound.values().next().value;
  }
  return settings;
}
function snapshot(r) {
  return [
    r.runId,
    r.provider,
    r.conversationId,
    r.cwd,
    r.spaceId,
    r.taskId,
    r.agentSessionId,
    r.requestedModel,
    r.requestedEffort,
    r.initialSettings?.model,
    r.initialSettings?.effort,
    r.model,
    r.effort,
    r.sandbox,
    r.mode,
    r.status
  ];
}
function invalid() {
  throw new Error("Cannot verify the model switch history. Review the original conversation.");
}
function selectionHistory(provider, turns) {
  const legacy = turns.filter((r) => !r.selection);
  const settings = (model, effort) => normalizeModelSelection(provider, model, effort);
  const verified = merge2(legacy.flatMap((r) => [
    settings(r.initialSettings?.model, r.initialSettings?.effort),
    settings(r.model, r.effort)
  ]));
  let pin = merge2([verified, ...legacy.map((r) => settings(r.requestedModel, r.requestedEffort))]);
  let confirmed2 = verified.model ? { model: verified.model, effort: verified.effort } : void 0;
  let applying;
  let uncertain = false;
  let consumedRevision;
  let epoch = digest([provider, verified.model, verified.effort]);
  let last = turns[0];
  let head = digest(legacy.map((r) => digest(snapshot(r))).sort());
  const successors = /* @__PURE__ */ new Map();
  const consumed = /* @__PURE__ */ new Set();
  for (const r of turns) {
    if (!r.selection) continue;
    if (!legacy.length || successors.has(r.selection.previous)) invalid();
    successors.set(r.selection.previous, r);
  }
  while (successors.size) {
    const r = successors.get(head);
    if (!r || !r.requestedModel || !r.initialSettings || !confirmed2 || successors.size > 1 && r.status === "running") invalid();
    successors.delete(head);
    const revision = r.selection.revision;
    if (revision) {
      if (consumed.has(revision)) invalid();
      consumed.add(revision);
      consumedRevision = revision;
      epoch = digest([epoch, revision, r.runId]);
    } else if (!consumedRevision || uncertain || pin.model !== r.requestedModel || pin.effort !== r.requestedEffort) {
      invalid();
    }
    const initial = r.initialSettings;
    if (initial.model) {
      if (initial.model !== r.requestedModel || r.requestedEffort && initial.effort !== r.requestedEffort || r.model && (r.model !== initial.model || r.effort !== initial.effort)) invalid();
      confirmed2 = { model: initial.model, effort: initial.effort };
      pin = confirmed2;
    } else if (initial.effort || r.model) invalid();
    if (!r.model && (r.effort || r.status === "success")) invalid();
    uncertain = r.status !== "running" && !r.model;
    if (revision && r.status === "running" && !initial.model) {
      applying = { model: r.requestedModel, effort: r.requestedEffort };
    }
    head = digest([head, revision, snapshot(r)]);
    last = r;
  }
  return { pin, head, last, consumed, confirmed: confirmed2, applying, uncertain, epoch, consumedRevision };
}

// src/runner/run-store.ts
function assertRunId(runId) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(runId)) throw new Error("Invalid run ID.");
}
function isLive(pid) {
  if (!pid || !Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error2) {
    return error2.code !== "ESRCH";
  }
}
function sanitizeStoredDeniedAction(provider, entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const raw = entry;
  const originalAction = typeof raw.action === "string" ? raw.action : false;
  const reason = isPermissionDenialReason(raw.reason) ? raw.reason : void 0;
  const detail = permissionDenialDetailOf(
    reason,
    { check: raw.check, editShape: raw.editShape },
    originalAction,
    { provider, allowAnonymizedAction: true }
  );
  return {
    action: "Denied action",
    ...reason && { reason },
    ...detail
  };
}
function sanitizeStoredDeniedActions(provider, entries) {
  return entries.map((entry) => sanitizeStoredDeniedAction(provider, entry)).filter((entry) => entry !== null);
}
function normalizeStoredDeniedActions(record2) {
  if (Array.isArray(record2.deniedActions)) {
    return {
      ...record2,
      deniedActions: sanitizeStoredDeniedActions(record2.provider, record2.deniedActions)
    };
  }
  if ("deniedActions" in record2) {
    const { deniedActions: _malformed, ...rest } = record2;
    return rest;
  }
  return record2;
}
function parseRecord(raw, target) {
  const record2 = JSON.parse(raw);
  if (typeof record2?.startedAt !== "string" || typeof record2.provider !== "string") {
    throw new Error("Invalid local turn record.");
  }
  if (target && ("conversationId" in target ? record2.conversationId !== target.conversationId || record2.provider.toLowerCase() !== target.provider.toLowerCase() : record2.spaceId !== target.workstreamSpaceId || record2.taskId !== target.workstreamTaskId || record2.agentSessionId !== target.agentSessionId)) return null;
  if (record2.selection !== void 0 && !selectionSchema.safeParse(record2.selection).success) {
    throw new Error("Invalid local selection record.");
  }
  if (record2.model !== void 0 && !isSafeModelId(record2.model) || record2.effort !== void 0 && !isSafeEffort(record2.effort) || record2.initialSettings !== void 0 && (!record2.initialSettings || typeof record2.initialSettings !== "object" || Array.isArray(record2.initialSettings)) || record2.initialSettings?.model !== void 0 && !isSafeModelId(record2.initialSettings.model) || record2.initialSettings?.effort !== void 0 && !isSafeEffort(record2.initialSettings.effort) || record2.requestedModel !== void 0 && !isSafeModelId(record2.requestedModel) || record2.requestedEffort !== void 0 && !isSafeEffort(record2.requestedEffort)) {
    throw new Error("Invalid local model or effort.");
  }
  const diagnostics = permissionDiagnosticsOf(record2.permissionDiagnostics);
  const signals = runSignalsOf(record2.runSignals);
  if (diagnostics) record2.permissionDiagnostics = diagnostics;
  else delete record2.permissionDiagnostics;
  if (signals) record2.runSignals = signals;
  else delete record2.runSignals;
  if (!record2.initialSettings && record2.model && !record2.requestedModel && !record2.requestedEffort && !record2.effort) {
    record2.requestedModel = record2.model;
    delete record2.model;
  }
  const normalized = normalizeStoredDeniedActions(record2);
  if (normalized.protocol === "acp" && normalized.status === "running" && !isLive(normalized.ownerPid)) {
    return {
      ...normalized,
      ownerPid: void 0,
      status: "error",
      changesVerified: false,
      finishedAt: normalized.finishedAt ?? (/* @__PURE__ */ new Date()).toISOString(),
      model: void 0,
      effort: void 0,
      error: "Worker interrupted. Review the workspace before resuming the original conversation."
    };
  }
  return normalized;
}
function resolveDefaultRunStoreDir() {
  const fromPluginData = process.env.DROID_PLUGIN_DATA?.trim();
  if (fromPluginData) {
    return fromPluginData;
  }
  return join9(homedir2(), ".factory", "data", "factory-byok-extended");
}
var RunStore = class {
  baseDir;
  runsDir;
  logsDir;
  constructor(options = {}) {
    this.baseDir = options.baseDir ?? resolveDefaultRunStoreDir();
    this.runsDir = join9(this.baseDir, "runs");
    this.logsDir = join9(this.baseDir, "logs");
  }
  getRunPath(runId) {
    assertRunId(runId);
    return join9(this.runsDir, `${runId}.json`);
  }
  getLogPath(runId) {
    assertRunId(runId);
    return join9(this.logsDir, `${runId}.jsonl`);
  }
  async ensureDirectories() {
    await Promise.all([
      mkdir(this.runsDir, { recursive: true, mode: 448 }),
      mkdir(this.logsDir, { recursive: true, mode: 448 })
    ]);
  }
  async saveRun(record2) {
    await this.ensureDirectories();
    const sanitized = normalizeStoredDeniedActions(record2);
    const target = this.getRunPath(sanitized.runId);
    const tmp = `${target}.${randomUUID2()}.tmp`;
    await writeFile2(tmp, `${JSON.stringify(sanitized, null, 2)}
`, { mode: 384, flag: "wx" });
    await rename(tmp, target);
  }
  async appendEventLog(runId, event) {
    await this.ensureDirectories();
    await appendFile(this.getLogPath(runId), `${JSON.stringify(event)}
`, { mode: 384 });
  }
  async reconcileIfDead(raw, parsed) {
    if (!parsed || parsed.protocol !== "acp" || parsed.status !== "error") return parsed;
    try {
      const orig = JSON.parse(raw);
      if (orig.status !== "running" || typeof orig.ownerPid !== "number") return parsed;
      const deadPid = orig.ownerPid;
      const persist = async () => {
        const currentRaw = await readFile2(this.getRunPath(parsed.runId), "utf8").catch(() => null);
        if (!currentRaw) return;
        const currentOrig = JSON.parse(currentRaw);
        if (currentOrig.status !== "running" || currentOrig.ownerPid !== deadPid) return;
        const rechecked = parseRecord(currentRaw);
        if (rechecked && rechecked.status === "error") {
          await this.saveRun(rechecked);
        }
      };
      if (parsed.conversationId) {
        await this.withSelectionLock(parsed, persist).catch(() => {
        });
      } else {
        await persist().catch(() => {
        });
      }
    } catch {
    }
    return parsed;
  }
  async getRun(runId) {
    try {
      const raw = await readFile2(this.getRunPath(runId), "utf8");
      return await this.reconcileIfDead(raw, parseRecord(raw));
    } catch (err) {
      if (err.code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }
  async listRuns(limit = 20) {
    return this.readRecords(limit);
  }
  async readRecords(limit, target) {
    let entries;
    try {
      entries = await readdir(this.runsDir);
    } catch (err) {
      if (err.code === "ENOENT") {
        return [];
      }
      throw err;
    }
    const records = [];
    for (const file of entries) {
      if (!file.endsWith(".json")) continue;
      try {
        const raw = await readFile2(join9(this.runsDir, file), "utf8");
        const record2 = parseRecord(raw, target);
        if (record2) {
          if (!target) await this.reconcileIfDead(raw, record2);
          records.push(record2);
        }
      } catch {
        if (target) throw new Error("Incomplete local turn history. Cannot verify continuation restrictions.");
      }
    }
    records.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return limit > 0 ? records.slice(0, limit) : records;
  }
  async resolveConversation(target) {
    return (await this.resolveTurn(target)).previous;
  }
  async resolveTurn(target, ownerLookup = false) {
    const turns = await this.readRecords(0, target);
    if (!target.conversationId.trim() || !turns.length) {
      throw new Error("No local conversation for this provider. Check the conversation or start a new one.");
    }
    const acp = turns.filter((r) => r.protocol === "acp");
    if (!acp.length) {
      throw new Error("Legacy conversation cannot resume over ACP. Its logs are preserved. Start a new conversation explicitly.");
    }
    const cwd = await realpath3(target.cwd);
    if (acp.some((r) => r.cwd !== cwd)) {
      throw new Error("This conversation belongs to a different workspace. Use its original workspace.");
    }
    const provider = target.provider.toLowerCase();
    const { last, pin, head, consumed, ...state } = selectionHistory(provider, acp);
    const previous = { ...last };
    if ((ownerLookup || last.selection) && acp.length !== turns.length) {
      throw new Error("Cannot verify a mixed legacy and ACP conversation.");
    }
    for (const key of ["spaceId", "taskId"]) {
      const bound = new Set(acp.map((r) => r[key]).filter(Boolean));
      if (bound.size > 1 || target[key] !== void 0 && bound.size && !bound.has(target[key]) || (ownerLookup || last.selection) && acp.some((r) => !r[key])) {
        throw new Error("This conversation belongs to another Workstream, task or agent. Use its original link.");
      }
      previous[key] = bound.values().next().value;
    }
    const agents = new Set(acp.map((r) => r.agentSessionId).filter(Boolean));
    if (target.agentSessionId !== void 0) {
      if (agents.size && !agents.has(target.agentSessionId)) {
        if (agents.size !== 1 || !target.allowOwnershipTransfer) {
          throw new Error("This conversation belongs to another Workstream, task or agent. Use its original link.");
        }
        previous.agentSessionId = agents.values().next().value;
      } else {
        if (agents.size > 1) {
          const chronological = [...acp].reverse();
          const transfers = chronological.slice(1).filter((r, index) => r.agentSessionId !== chronological[index]?.agentSessionId).length;
          if (agents.size !== 2 || transfers !== 1 || acp[0]?.agentSessionId !== target.agentSessionId) {
            throw new Error("This conversation has an ambiguous ownership history. Use its current link.");
          }
        }
        previous.agentSessionId = target.agentSessionId;
      }
    } else {
      if (agents.size > 1) throw new Error("This conversation has multiple owners. Supply its current owner.");
      previous.agentSessionId = agents.values().next().value;
    }
    if ((ownerLookup || last.selection || target.agentSessionId !== void 0) && acp.some((r) => !r.agentSessionId)) {
      throw new Error("This conversation belongs to another Workstream, task or agent. Use its original link.");
    }
    const active = acp.filter((r) => r.status === "running");
    if (active.length && (!ownerLookup || active.length > 1)) {
      throw new Error("A turn is already running for this conversation. Wait for it or stop it first.");
    }
    const requested = normalizeModelSelection(provider, target.model, target.effort);
    for (const key of ["model", "effort"]) {
      if (requested[key] !== void 0 && pin[key] !== requested[key]) {
        throw new Error("Cannot change the model or effort for this conversation. Start a new conversation explicitly.");
      }
      previous[key === "model" ? "requestedModel" : "requestedEffort"] = pin[key];
    }
    if (previous.provider === "antigravity") {
      const required2 = acp.some((r) => r.sandbox === true);
      if (required2 && target.sandbox === false) {
        throw new Error("Cannot disable the sandbox for this conversation. Start a new conversation explicitly.");
      }
      if (!required2 && target.sandbox !== true && acp.some((r) => r.sandbox !== false)) {
        throw new Error("The original sandbox setting is unknown. Resume with sandbox enabled or start a new conversation explicitly.");
      }
      previous.sandbox = required2 || target.sandbox === true;
    }
    const thread = {
      provider,
      cwd,
      conversationId: target.conversationId,
      busy: !!active.length,
      ...state
    };
    return { previous, thread, head, consumed };
  }
  async withSwitchTarget(scope, fn, expectedHead) {
    const { workstreamSpaceId: spaceId, workstreamTaskId: taskId, agentSessionId } = scope;
    if (!spaceId || !taskId || !agentSessionId || !scope.orchestratorSessionId) {
      throw new Error("Missing or invalid linked conversation owner.");
    }
    return this.withSelectionLock({ spaceId, taskId, agentSessionId }, async () => {
      const linked = await this.readRecords(0, scope);
      const first = linked[0];
      if (!first?.conversationId || linked.some((r) => r.protocol !== "acp" || r.provider !== first.provider || r.conversationId !== first.conversationId || r.cwd !== first.cwd)) {
        throw new Error("Cannot identify one linked ACP conversation for this wrapper and task.");
      }
      const { thread, head } = await this.resolveTurn({
        provider: first.provider,
        cwd: first.cwd,
        conversationId: first.conversationId,
        spaceId,
        taskId,
        agentSessionId
      }, true);
      if (expectedHead !== void 0 && head !== expectedHead) throw new Error("The linked history changed.");
      if (!thread.confirmed) throw new Error("The linked conversation has no verified model yet.");
      return await fn(thread);
    });
  }
  async withSelectionLock({ spaceId, taskId, agentSessionId }, fn) {
    if (!spaceId || !taskId || !agentSessionId) return fn();
    const release = await this.claim(
      ["selection", spaceId, taskId, agentSessionId],
      "The linked selection is being updated. Check it again.",
      Date.now() + 5e3
    );
    try {
      return await fn();
    } finally {
      await release();
    }
  }
  async claimConversation(provider, conversationId) {
    return this.claim(
      [provider, conversationId],
      "A turn is already running for this conversation. Wait for it or stop it first."
    );
  }
  async claim(identity, conflict, deadline = 0) {
    const key = createHash5("sha256").update(JSON.stringify(identity)).digest("hex");
    const dir = join9(this.baseDir, "turns", key);
    await mkdir(dir, { recursive: true, mode: 448 });
    const ticket = `${process.pid}-${randomUUID2()}`;
    const path = join9(dir, ticket);
    await writeFile2(path, "", { flag: "wx", mode: 384 });
    const release = () => unlink(path);
    try {
      const peers = await readdir(dir);
      if (peers.some((name) => name !== ticket && isLive(Number(name.split("-")[0])))) {
        if (Date.now() >= deadline) throw new Error(conflict);
        await release();
        await delay(15 + Math.random() * 25);
        return this.claim(identity, conflict, deadline);
      }
      return release;
    } catch (error2) {
      await release();
      throw error2;
    }
  }
  async readEventLog(runId) {
    try {
      const raw = await readFile2(this.getLogPath(runId), "utf8");
      const events = [];
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          events.push(JSON.parse(trimmed));
        } catch {
        }
      }
      return events;
    } catch (err) {
      if (err.code === "ENOENT") {
        return [];
      }
      throw err;
    }
  }
};

// src/runner/execute.ts
import { randomUUID as randomUUID4 } from "node:crypto";
import { realpath as realpath6 } from "node:fs/promises";
import { delimiter as delimiter6 } from "node:path";
init_types2();

// src/routing/switch-store.ts
init_zod();
init_types2();
import { createHash as createHash6, randomUUID as randomUUID3 } from "node:crypto";
import { join as join11 } from "node:path";

// src/routing/schema.ts
init_zod();
init_types2();
var providerId = external_exports.enum(["antigravity", "grok", "codex", "claude"]);
var effortId = external_exports.string().refine(isSafeEffort, "Unsupported effort.");
var modelId = external_exports.string().refine(isSafeModelId, "Invalid model ID.");
var bindingId = external_exports.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
var routeSchema = external_exports.object({
  provider: providerId,
  agentLabel: external_exports.enum(["[Antigravity]", "[Grok]", "[Codex]", "[Claude]"]),
  model: modelId.optional(),
  effort: effortId.optional()
}).strict().refine((route) => route.agentLabel.slice(1, -1).toLowerCase() === route.provider && (!route.effort || !!route.model), "Inconsistent route.");
var handoffSchema = external_exports.object({
  orchestratorSessionId: bindingId,
  routeId: external_exports.string().uuid()
}).strict();
var routeRequest = external_exports.object({
  action: external_exports.enum(["set", "show", "clear", "resolve"]),
  workstreamSpaceId: bindingId,
  orchestratorSessionId: bindingId,
  workstreamTaskId: bindingId.optional().describe("Resolve: bind handoff."),
  provider: providerId.optional(),
  model: external_exports.string().trim().max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9./:_ ·()-]*$/).optional(),
  effort: effortId.optional()
}).strict();
var RouteError = class extends Error {
};

// src/routing/store.ts
init_zod();
import { lstat, mkdir as mkdir2, readFile as readFile3, readdir as readdir2, realpath as realpath4, rename as rename2, rm as rm2, writeFile as writeFile3 } from "node:fs/promises";
import { isAbsolute as isAbsolute9, join as join10, resolve as resolve10 } from "node:path";
var snapshot2 = external_exports.object({ routeId: external_exports.string().uuid(), route: routeSchema }).strict();
var selection = snapshot2.refine((value) => !!value.route.model, "A standing preference requires a model.");
var assignment = snapshot2.extend({ defaultId: external_exports.string().uuid().optional() }).strict().refine((value) => !value.defaultId || !!value.route.model, "An inherited assignment requires a model.");
var approvalMode = external_exports.enum(["orchestrator", "human"]);
var policy = external_exports.object({ mode: approvalMode, revision: external_exports.string().uuid() }).strict();
var storageError = () => new RouteError("Cannot verify private route storage. Do not delegate.");
function missing(error2) {
  return error2?.code === "ENOENT";
}
async function privateDirectory(root, segments, create = false) {
  if (!isAbsolute9(root) || root === "/" || resolve10(root) !== root || /[\x00-\x1f$]/.test(root)) throw storageError();
  let path = resolve10(root);
  if (create) await mkdir2(path, { recursive: true, mode: 448 });
  try {
    if (await realpath4(path) !== path) throw storageError();
    for (const segment of ["", ...segments]) {
      path = join10(path, segment);
      if (create && segment) await mkdir2(path, { recursive: true, mode: 448 });
      const stat2 = await lstat(path);
      if (!stat2.isDirectory() || stat2.uid !== process.getuid?.() || stat2.mode & (segment ? 63 : 18)) {
        throw storageError();
      }
    }
    return path;
  } catch (error2) {
    if (!create && missing(error2)) return;
    throw storageError();
  }
}
async function load(path, schema) {
  try {
    const stat2 = await lstat(path);
    if (!stat2.isFile() || stat2.uid !== process.getuid?.() || stat2.mode & 63 || stat2.size > 2048) throw storageError();
    return schema.parse(JSON.parse(await readFile3(path, "utf8")));
  } catch (error2) {
    if (missing(error2)) return null;
    throw storageError();
  }
}

// src/routing/switch-store.ts
var choice = external_exports.object({
  model: external_exports.string().refine(isSafeModelId),
  effort: external_exports.string().refine(isSafeEffort).optional()
}).strict();
var metadata = external_exports.object({
  binding: external_exports.string().regex(/^[a-f0-9]{64}$/),
  generation: external_exports.string().uuid(),
  recovery: external_exports.boolean(),
  pending: choice.nullable()
}).strict();
var digest2 = (...parts) => createHash6("sha256").update(JSON.stringify(parts)).digest("hex");
var threadKey = (target) => digest2(target.provider, target.conversationId, target.cwd);
var bindingKey = (target, scope) => digest2(
  threadKey(target),
  scope.workstreamSpaceId,
  scope.orchestratorSessionId,
  scope.workstreamTaskId,
  scope.agentSessionId
);
async function switchSnapshot(baseDir, target, scope) {
  const dir = await privateDirectory(baseDir, ["switches"]);
  const saved = dir ? await load(join11(dir, `${threadKey(target)}.json`), metadata) : null;
  const id = digest2(threadKey(target), saved);
  const spent = !saved?.pending || target.consumedRevision === id;
  if (saved && scope && saved.binding !== bindingKey(target, scope) && !spent) {
    throw new RouteError("The pending selection belongs to a different Workstream binding.");
  }
  return { id, saved };
}
async function readSwitchPending(baseDir, target, scope, ingress) {
  const { id, saved } = await switchSnapshot(baseDir, target, scope);
  if (ingress !== void 0 && id !== ingress) {
    throw new RouteError("The queued selection changed during this follow-up. Check the thread before continuing.");
  }
  if (!saved?.pending || target.consumedRevision === id) return;
  if (target.uncertain && !saved.recovery) {
    throw new RouteError("The previous configuration is uncertain. The orchestrator must explicitly set or clear the switch.");
  }
  return { ...saved.pending, revision: id };
}

// src/skills/index.ts
import { lstat as lstat2, readdir as readdir3, readFile as readFile4, realpath as realpath5, stat } from "node:fs/promises";
import { homedir as homedir3 } from "node:os";
import { dirname as dirname4, isAbsolute as isAbsolute10, join as join12, relative as relative3 } from "node:path";
var SKILL_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
var MAX_SKILL_BODY_BYTES = 16384;
var MAX_SKILLS_PER_TURN = 4;
var MAX_TOTAL_SKILL_BYTES = 32768;
var MAX_SKILL_FILE_READ_BYTES = 65536;
var EXCLUDED_SKILLS = /* @__PURE__ */ new Set(["external-harness"]);
function isSafeSkillName(name) {
  return SKILL_NAME_RE.test(name);
}
function resolveFactoryHome(explicit) {
  const raw = explicit !== void 0 ? explicit : process.env.FBE_FACTORY_HOME;
  if (raw !== void 0) {
    const trimmed = raw.trim();
    return trimmed && isAbsolute10(trimmed) ? trimmed : null;
  }
  const home = homedir3();
  return home && isAbsolute10(home) ? join12(home, ".factory") : null;
}
async function safeRealpath2(path) {
  try {
    return await realpath5(path);
  } catch {
    return null;
  }
}
function isContained(rootReal, targetReal) {
  const rel = relative3(rootReal, targetReal);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute10(rel);
}
function unquote(value) {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    if ((first === '"' || first === "'") && trimmed[trimmed.length - 1] === first) {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed.replace(/\s+#.*$/, "").trim();
}
function parseSkillMarkdown(raw, fallbackName) {
  const fields3 = {};
  let bodySource = raw;
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  if (fmMatch) {
    bodySource = raw.slice(fmMatch[0].length);
    for (const line of fmMatch[1].split(/\r?\n/)) {
      if (!line || /^\s/.test(line) || line.trimStart().startsWith("#")) continue;
      const match = /^([a-zA-Z0-9_-]+):[ \t]*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1];
      const val = match[2].trim();
      if (val && val !== "|" && val !== ">" && val !== "|-" && val !== ">-") {
        fields3[key] = unquote(val);
      }
    }
  } else {
    const emptyFm = /^---\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
    if (emptyFm) bodySource = raw.slice(emptyFm[0].length);
  }
  const name = fields3.name || fallbackName;
  const description = fields3.description || void 0;
  const acpDefault = fields3["acp-default"]?.toLowerCase() === "true";
  const disableModelInvocation = fields3["disable-model-invocation"]?.toLowerCase() === "true";
  return { name, description, acpDefault, disableModelInvocation, body: bodySource.trim() };
}
function extractPluginEntries(parsed, fallbackId) {
  const out = [];
  const visit = (node, inheritedIds) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inheritedIds);
      return;
    }
    const obj = node;
    const ids = [...inheritedIds];
    if (typeof obj.pluginId === "string" && obj.pluginId.trim()) ids.push(obj.pluginId.trim());
    if (typeof obj.name === "string" && obj.name.trim()) ids.push(obj.name.trim());
    if (typeof obj.installPath === "string") {
      out.push({ ids, installPath: obj.installPath });
      return;
    }
    if (obj.entry && typeof obj.entry === "object") {
      visit(obj.entry, ids);
    }
    if (obj.plugins && typeof obj.plugins === "object" && !Array.isArray(obj.plugins)) {
      const record2 = obj.plugins;
      for (const key of Object.keys(record2).sort()) {
        visit(record2[key], [...ids, key]);
      }
    }
  };
  visit(parsed, fallbackId ? [fallbackId] : []);
  return out;
}
async function readEnabledPlugins(factoryHome) {
  const homeReal = await safeRealpath2(factoryHome);
  if (!homeReal) return null;
  const settingsReal = await safeRealpath2(join12(homeReal, "settings.json"));
  if (!settingsReal || !isContained(homeReal, settingsReal)) return null;
  try {
    const parsed = JSON.parse(await readFile4(settingsReal, "utf8"));
    const raw = parsed?.enabledPlugins;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "boolean") out[key] = value;
    }
    return out;
  } catch {
    return null;
  }
}
function isPluginDisabled(ids, enabledPlugins) {
  if (!enabledPlugins) return false;
  return ids.some((id) => enabledPlugins[id] === false);
}
var PROJECT_SKILL_SUBDIRS = [
  [".factory", "skills"],
  [".agents", "skills"],
  [".claude", "skills"]
];
async function collectProjectRoots(cwd) {
  const start = await safeRealpath2(cwd);
  if (!start) return [];
  const chain = [];
  let current2 = start;
  for (let depth = 0; depth < 32; depth += 1) {
    chain.push(current2);
    try {
      await lstat2(join12(current2, ".git"));
      return chain;
    } catch {
    }
    const parent = dirname4(current2);
    if (parent === current2) break;
    current2 = parent;
  }
  return [start];
}
async function scanSkillsDir(skillsDir, source, discovered) {
  const rootReal = await safeRealpath2(skillsDir);
  if (!rootReal) return;
  let entries;
  try {
    entries = (await readdir3(rootReal)).sort((a, b) => a.localeCompare(b));
  } catch {
    return;
  }
  for (const entry of entries) {
    if (EXCLUDED_SKILLS.has(entry)) continue;
    const skillDirReal = await safeRealpath2(join12(rootReal, entry));
    if (!skillDirReal || !isContained(rootReal, skillDirReal)) continue;
    const skillFileReal = await safeRealpath2(join12(skillDirReal, "SKILL.md"));
    if (!skillFileReal || !isContained(skillDirReal, skillFileReal)) continue;
    let fileSize;
    try {
      const info = await stat(skillFileReal);
      if (!info.isFile()) continue;
      fileSize = info.size;
    } catch {
      continue;
    }
    if (fileSize > MAX_SKILL_FILE_READ_BYTES) {
      if (isSafeSkillName(entry) && !discovered.has(entry)) {
        discovered.set(entry, {
          name: entry,
          acpDefault: false,
          disableModelInvocation: false,
          body: "",
          bodyBytes: fileSize,
          oversized: true,
          source
        });
      }
      continue;
    }
    let raw;
    try {
      raw = await readFile4(skillFileReal, "utf8");
    } catch {
      continue;
    }
    const parsed = parseSkillMarkdown(raw, entry);
    if (!isSafeSkillName(parsed.name) || EXCLUDED_SKILLS.has(parsed.name)) continue;
    if (discovered.has(parsed.name)) continue;
    const bodyBytes = Buffer.byteLength(parsed.body, "utf8");
    const oversized = bodyBytes > MAX_SKILL_BODY_BYTES;
    if (!parsed.body && !oversized) continue;
    discovered.set(parsed.name, {
      ...parsed,
      body: oversized ? "" : parsed.body,
      bodyBytes,
      oversized,
      source
    });
  }
}
async function collectPluginSkillDirs(factoryHome) {
  const pluginsRoot = await safeRealpath2(join12(factoryHome, "plugins"));
  if (!pluginsRoot) return [];
  const installedDir = await safeRealpath2(join12(pluginsRoot, "installed_plugins"));
  if (!installedDir || !isContained(pluginsRoot, installedDir)) return [];
  const enabledPlugins = await readEnabledPlugins(factoryHome);
  let files;
  try {
    files = (await readdir3(installedDir)).filter((f) => f.endsWith(".json")).sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
  const seen = /* @__PURE__ */ new Set();
  const skillDirs = [];
  for (const file of files) {
    const fileReal = await safeRealpath2(join12(installedDir, file));
    if (!fileReal || !isContained(installedDir, fileReal)) continue;
    let parsed;
    try {
      parsed = JSON.parse(await readFile4(fileReal, "utf8"));
    } catch {
      continue;
    }
    const fallbackId = file.slice(0, -".json".length);
    for (const { ids, installPath } of extractPluginEntries(parsed, fallbackId)) {
      if (isPluginDisabled(ids, enabledPlugins)) continue;
      if (!isAbsolute10(installPath)) continue;
      const installReal = await safeRealpath2(installPath);
      if (!installReal || !isContained(pluginsRoot, installReal) || seen.has(installReal)) continue;
      seen.add(installReal);
      skillDirs.push(join12(installReal, "skills"));
    }
  }
  return skillDirs;
}
async function discoverInstalledSkills(options) {
  const discovered = /* @__PURE__ */ new Map();
  if (isAbsolute10(options.cwd)) {
    for (const root of await collectProjectRoots(options.cwd)) {
      for (const segments of PROJECT_SKILL_SUBDIRS) {
        await scanSkillsDir(join12(root, ...segments), "project", discovered);
      }
    }
  }
  const factoryHome = resolveFactoryHome(options.factoryHome);
  if (factoryHome) {
    await scanSkillsDir(join12(factoryHome, "skills"), "user", discovered);
    for (const pluginSkillsDir of await collectPluginSkillDirs(factoryHome)) {
      await scanSkillsDir(pluginSkillsDir, "plugin", discovered);
    }
  }
  return discovered;
}
function formatSkillsBlock(skills) {
  if (skills.length === 0) return void 0;
  const header = [
    `[Factory Skills: ${skills.map((s) => s.name).join(", ")}]`,
    "Apply the following skill instructions for this turn while obeying [Edit-Only Boundary] above."
  ].join("\n");
  const sections = skills.map((s) => `## Skill: ${s.name}
${s.body}`);
  return `${header}

${sections.join("\n\n")}`;
}
function appendDefaultSkills(discovered, selected, totalBytes) {
  const chosen = new Set(selected.map((s) => s.name));
  const candidates = [...discovered.values()].filter((s) => s.acpDefault && !s.disableModelInvocation && !s.oversized && !chosen.has(s.name)).sort((a, b) => a.name.localeCompare(b.name));
  for (const skill of candidates) {
    if (selected.length >= MAX_SKILLS_PER_TURN) break;
    if (totalBytes + skill.bodyBytes > MAX_TOTAL_SKILL_BYTES) continue;
    selected.push(skill);
    totalBytes += skill.bodyBytes;
  }
}
async function resolveTurnSkills(options) {
  const { cwd, requestedSkills, isContinuation, reinjectDefaults = false, factoryHome } = options;
  const includeDefaults = !isContinuation || reinjectDefaults;
  if (requestedSkills !== void 0) {
    if (requestedSkills.length === 0) return { appliedSkills: [] };
    const unique = [];
    const seen = /* @__PURE__ */ new Set();
    for (const rawName of requestedSkills) {
      if (!isSafeSkillName(rawName)) {
        throw new Error(`Invalid Factory skill name: '${rawName}'.`);
      }
      if (EXCLUDED_SKILLS.has(rawName)) {
        throw new Error(`Factory skill '${rawName}' cannot be forwarded.`);
      }
      if (!seen.has(rawName)) {
        seen.add(rawName);
        unique.push(rawName);
      }
    }
    if (unique.length > MAX_SKILLS_PER_TURN) {
      throw new Error(`Too many Factory skills requested (maximum ${MAX_SKILLS_PER_TURN} per turn).`);
    }
    const discovered2 = await discoverInstalledSkills({ cwd, factoryHome });
    const selected2 = [];
    let totalBytes = 0;
    for (const name of unique) {
      const skill = discovered2.get(name);
      if (!skill) {
        throw new Error(`Unknown Factory skill: '${name}'.`);
      }
      if (skill.oversized) {
        throw new Error(
          `Factory skill '${name}' exceeds the maximum size of ${MAX_SKILL_BODY_BYTES} bytes.`
        );
      }
      totalBytes += skill.bodyBytes;
      if (totalBytes > MAX_TOTAL_SKILL_BYTES) {
        throw new Error(
          `Combined Factory skills exceed the maximum size of ${MAX_TOTAL_SKILL_BYTES} bytes.`
        );
      }
      selected2.push(skill);
    }
    if (includeDefaults) {
      appendDefaultSkills(discovered2, selected2, totalBytes);
    }
    return {
      appliedSkills: selected2.map((s) => s.name),
      block: formatSkillsBlock(selected2)
    };
  }
  if (!includeDefaults) {
    return { appliedSkills: [] };
  }
  const discovered = await discoverInstalledSkills({ cwd, factoryHome });
  const selected = [];
  appendDefaultSkills(discovered, selected, 0);
  return {
    appliedSkills: selected.map((s) => s.name),
    block: formatSkillsBlock(selected)
  };
}

// src/runner/changes.ts
import { execFile as execFile6 } from "node:child_process";
import { lstat as lstat3 } from "node:fs/promises";
import { join as join13 } from "node:path";
import { promisify as promisify5 } from "node:util";
var git = promisify5(execFile6);
async function snapshotChanges(root) {
  if (!root) return;
  try {
    const { stdout } = await git("git", [
      "status",
      "--porcelain=v2",
      "-z",
      "--no-renames",
      "--untracked-files=all"
    ], { cwd: root, maxBuffer: 10 * 1024 * 1024, timeout: 15e3 });
    const state = /* @__PURE__ */ new Map();
    for (const entry of stdout.split("\0")) {
      if (!entry) continue;
      const path = /^(?:1 (?:\S+ ){7}|u (?:\S+ ){9}|\? )(.+)$/s.exec(entry)?.[1];
      if (!path || path.includes("\uFFFD")) return;
      try {
        const stat2 = await lstat3(join13(root, path), { bigint: true });
        state.set(path, `${entry}:${stat2.ino}:${stat2.mtimeNs}:${stat2.size}:${stat2.mode}`);
      } catch (error2) {
        if (error2.code !== "ENOENT") throw error2;
        state.set(path, entry);
      }
    }
    return state;
  } catch {
    return void 0;
  }
}
async function summarizeChanges(audit, before) {
  const after = await snapshotChanges(audit.repoRoot);
  audit.changedFiles = [];
  if (!before || !after || audit.headChanged) {
    audit.diffStat = "";
    return false;
  }
  const paths = /* @__PURE__ */ new Set([...before.keys(), ...after.keys()]);
  audit.changedFiles = [...paths].filter((path) => before.get(path) !== after.get(path)).sort();
  if (before.size) {
    audit.diffStat = audit.repoRoot && audit.changedFiles.length > 0 ? await collectDiffStat(audit.repoRoot, audit.changedFiles) : "";
  }
  return true;
}

// src/runner/progress.ts
init_diagnostics();
function gitChange(audit) {
  if (audit.branchBefore !== audit.branchAfter) {
    return audit.headChanged ? "HEAD and branch changed" : "branch changed (HEAD unchanged)";
  }
  if (audit.headChanged) return "HEAD changed";
  if (audit.refsChanged) return "refs changed (HEAD unchanged)";
  return "HEAD unchanged";
}
function redactSecrets(text2) {
  return text2.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, "[REDACTED]").replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|xai-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{16,}|AIza[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED]").replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[REDACTED]").replace(/([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)[^@\s/]+@/gi, "$1[REDACTED]@").replace(/((?:^|[\W_])(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|secret|password)['"]?\s*[=:]\s*)['"]?[^\s'",}]+['"]?/gi, "$1[REDACTED]");
}
function activity(name, parameters) {
  const command = parameters?.command ?? parameters?.CommandLine;
  if (typeof command === "string") {
    const label = safeCheckLabel(command);
    if (label) return label;
  }
  const kind = classifyToolKind(name);
  if (kind === "read") return "Inspect files";
  if (kind === "edit") return "Edit files";
  if (kind === "execute") return "Run command";
  return "Tool action";
}
function summarizeTool(call) {
  return {
    name: activity(call.name, call.parameters),
    stepIndex: call.stepIndex,
    status: call.status,
    durationSeconds: call.durationSeconds
  };
}
function summarizeEvent(event) {
  const base = { timestamp: event.timestamp, provider: event.provider };
  switch (event.type) {
    case "init":
    case "checkpoint":
      return { ...base, type: event.type };
    case "tool_start":
    case "tool_end":
      return {
        ...base,
        type: event.type,
        toolName: activity(event.toolName, event.parameters),
        stepIndex: event.stepIndex,
        ...event.type === "tool_end" && event.error ? { error: { message: "Action failed" } } : {}
      };
    case "status":
      if (event.stepType === "permission" && ["waiting", "denied", "allowed"].includes(event.state ?? "")) {
        return { ...base, type: "status", stepType: "permission", state: event.state };
      }
      return;
    case "result":
      return { ...base, type: "result", status: event.status, response: "" };
    case "stderr":
    case "text_delta":
      return;
  }
}
function summarizeAudit(audit) {
  const findings = (items) => items.map(({ kind, lineNumber }) => ({
    kind,
    lineNumber,
    line: "",
    match: "",
    reason: "Forbidden third-party attribution"
  }));
  return {
    ...audit,
    blockedGitCommands: audit.blockedGitCommands.map((attempt) => ({
      ...attempt,
      argv: [],
      cwd: "",
      reason: "Blocked by the edit-only Git guard",
      subcommand: attempt.blockedTarget ?? attempt.subcommand
    })),
    attributionFindings: findings(audit.attributionFindings),
    unauthorizedCommits: audit.unauthorizedCommits.map((commit) => ({
      hash: commit.hash,
      authorEmail: "",
      authorName: "",
      message: "",
      attributionFindings: findings(commit.attributionFindings)
    }))
  };
}

// src/runner/execute.ts
init_diagnostics();
var EDIT_ONLY_PROMPT_PREFIX = [
  "[Edit-Only Boundary]",
  "You are executing as a delegated coding harness in edit-only mode.",
  "You may inspect files, edit workspace files, and run read-only/build/test commands as permitted.",
  "Do NOT run git commit, git push, git tag, git merge, git rebase, git cherry-pick, or any command that mutates git commits or history.",
  "Leave all edits in the working tree for Factory Droid to review, sign, and commit."
].join(" ");
function wrapEditOnlyPrompt(prompt, skillsBlock) {
  return skillsBlock ? `${EDIT_ONLY_PROMPT_PREFIX}

${skillsBlock}

${prompt}` : `${EDIT_ONLY_PROMPT_PREFIX}

${prompt}`;
}
function buildGuardedExtraEnv(guardBinDir, baseGuardedEnv, callerExtraEnv) {
  const result = {};
  if (callerExtraEnv) {
    Object.assign(result, callerExtraEnv);
  }
  const incomingPath = callerExtraEnv && typeof callerExtraEnv.PATH === "string" ? callerExtraEnv.PATH : baseGuardedEnv.PATH ?? process.env.PATH ?? "";
  const pathParts = incomingPath.split(delimiter6).filter((entry) => entry && entry !== guardBinDir);
  result.PATH = [guardBinDir, ...pathParts].join(delimiter6);
  return result;
}
async function prepareContinuation(store, request, hooks) {
  const { previous, thread, head, consumed } = await store.resolveTurn({
    ...request,
    allowOwnershipTransfer: !!hooks?.scope && hooks.scope.orchestratorSessionId === hooks.scope.agentSessionId
  });
  const inherited2 = { model: previous.requestedModel, effort: previous.requestedEffort };
  const linked = previous.spaceId && previous.taskId && previous.agentSessionId;
  const scope = hooks?.scope;
  const ownershipTransfer = !!scope && scope.orchestratorSessionId === scope.agentSessionId && scope.agentSessionId !== previous.agentSessionId;
  if (scope && (!linked || scope.workstreamSpaceId !== previous.spaceId || scope.workstreamTaskId !== previous.taskId || scope.agentSessionId !== previous.agentSessionId && !ownershipTransfer)) {
    throw new Error("Cannot change the linked owner or task without a verified transfer.");
  }
  const pending = linked && await store.withSelectionLock(previous, () => hooks ? hooks.read(thread) : readSwitchPending(store.baseDir, thread));
  if (!pending) {
    if (thread.uncertain) throw new Error("Uncertain configuration. Ask the orchestrator to set or clear the switch.");
    return {
      previous,
      settings: inherited2,
      selection: previous.selection && selectionSchema.parse({ version: 1, previous: head })
    };
  }
  if (!hooks || !thread.confirmed || consumed.has(pending.revision) || request.model !== void 0 || request.effort !== void 0 || !request.prompt.trim()) {
    throw new Error("A pending switch requires new work from the verified wrapper without a settings override.");
  }
  const settings = normalizeModelSelection(thread.provider, pending.model, pending.effort);
  if (!settings.model || settings.model !== pending.model || settings.effort !== pending.effort) {
    throw new Error("Cannot verify the queued model or effort.");
  }
  const selection2 = selectionSchema.parse({ version: 1, previous: head, revision: pending.revision });
  await hooks.validate(thread, pending);
  return {
    previous,
    settings,
    selection: selection2,
    claimSwitch: (record2) => store.withSwitchTarget(hooks.scope, async (current2) => {
      const latest = await hooks.read(current2);
      if (current2.busy || current2.provider !== thread.provider || current2.cwd !== thread.cwd || current2.conversationId !== thread.conversationId || current2.epoch !== thread.epoch || record2.agentSessionId !== previous.agentSessionId || record2.taskId !== previous.taskId || record2.spaceId !== previous.spaceId || latest?.revision !== selection2.revision || latest?.model !== settings.model || latest?.effort !== settings.effort) {
        throw new Error("The linked conversation or queued selection changed. Check the switch again.");
      }
      request.signal?.throwIfAborted();
      await store.saveRun(record2);
    }, head)
  };
}
async function executeHarnessRun(request, deps = {}) {
  const registry2 = deps.registry ?? createDefaultRegistry();
  const adapter = registry2.get(request.provider);
  const runStore = deps.runStore ?? new RunStore();
  const cwd = await realpath6(request.cwd);
  const provider = adapter.id;
  if (request.skipEditOnlyInstruction || request.dangerouslySkipPermissions) {
    throw new Error("The edit-only boundary and permission checks cannot be disabled.");
  }
  const { conversationId } = request;
  const release = conversationId ? await runStore.claimConversation(provider, conversationId) : void 0;
  try {
    const continuation = conversationId !== void 0 ? await prepareContinuation(runStore, { ...request, provider, cwd, conversationId }, deps.switches) : void 0;
    const prior = continuation?.previous;
    const resolvedSkills = await resolveTurnSkills({
      cwd,
      requestedSkills: request.skills,
      isContinuation: conversationId !== void 0,
      reinjectDefaults: prior !== void 0 && prior.status !== "success",
      factoryHome: deps.factoryHome
    });
    const selection2 = continuation?.settings ?? normalizeModelSelection(provider, request.model, request.effort);
    return await runTurn({
      ...request,
      provider,
      cwd,
      ...selection2,
      sandbox: request.sandbox ?? prior?.sandbox,
      mode: request.mode ?? (prior?.mode === "plan" ? "plan" : void 0),
      taskId: request.taskId ?? prior?.taskId,
      spaceId: request.spaceId ?? prior?.spaceId,
      agentSessionId: request.agentSessionId ?? prior?.agentSessionId
    }, { ...deps, registry: registry2, runStore }, adapter.agentLabel, resolvedSkills, continuation);
  } finally {
    await release?.();
  }
}
async function runTurn(request, deps, agentLabel, resolvedSkills, continuation) {
  const { registry: registry2, runStore, taskSync } = deps;
  const { cwd, provider, model, effort, mode, signal } = request;
  const runId = deps.runIdGenerator?.() ?? randomUUID4();
  const logPath = runStore.getLogPath(runId);
  const startedMs = Date.now();
  const ctx = {
    runId,
    provider,
    cwd,
    agentLabel,
    mode,
    logPath,
    requireExistingLink: deps.requireExistingLink || !!continuation?.selection,
    requestedModel: model,
    requestedEffort: effort,
    prompt: request.prompt,
    taskId: request.taskId,
    spaceId: request.spaceId,
    agentSessionId: request.agentSessionId
  };
  const running = {
    runId,
    provider,
    cwd,
    mode,
    logPath,
    initialSettings: {},
    requestedModel: model,
    requestedEffort: effort,
    selection: continuation?.selection,
    sandbox: provider === "antigravity" ? request.sandbox ?? false : void 0,
    protocol: "acp",
    ownerPid: process.pid,
    conversationId: request.conversationId,
    status: "running",
    startedAt: new Date(startedMs).toISOString(),
    toolCalls: [],
    ...resolvedSkills.appliedSkills.length > 0 && { appliedSkills: resolvedSkills.appliedSkills },
    taskId: ctx.taskId,
    spaceId: ctx.spaceId,
    agentSessionId: ctx.agentSessionId
  };
  if (await runStore.getRun(runId)) throw new Error("Run ID already exists. Original logs were preserved.");
  let writes = Promise.resolve();
  const pending = /* @__PURE__ */ new Set();
  const warnings = /* @__PURE__ */ new Set();
  const diagnostics = /* @__PURE__ */ new Set();
  const signals = /* @__PURE__ */ new Set();
  const observe = async (fn, sync = false) => {
    try {
      await fn();
    } catch {
      signals.add(sync ? "sync_failed" : "progress_not_saved");
      warnings.add("A progress update could not be delivered.");
    }
  };
  let mismatchedSession = false;
  let ready = false;
  const confirmation = (settings) => {
    const confirmedModel = isSafeModelId(settings.model) ? settings.model : void 0;
    const confirmedEffort = isSafeEffort(settings.effort) ? settings.effort : void 0;
    const expectedModel = running.model ?? model;
    const expectedEffort = running.effort ?? effort;
    if (expectedModel !== void 0 && confirmedModel !== expectedModel || expectedEffort !== void 0 && confirmedEffort !== expectedEffort) return;
    return { model: confirmedModel, effort: confirmedEffort };
  };
  const beforePrompt = async (settings) => {
    const initialSettings = confirmation(settings);
    if (ready || mismatchedSession || settings.provider !== provider || !settings.conversationId.trim() || running.conversationId && settings.conversationId !== running.conversationId || !initialSettings) {
      throw new Error("Could not verify the ACP session and settings.");
    }
    signal?.throwIfAborted();
    const verified = { ...running, conversationId: settings.conversationId, initialSettings, ...initialSettings };
    await writes;
    await runStore.withSelectionLock(verified, () => runStore.saveRun(verified));
    Object.assign(running, verified);
    ready = true;
  };
  const associate = (id, initialSettings) => {
    if (!id) return;
    if (running.conversationId && running.conversationId !== id) {
      mismatchedSession = true;
    } else if (!ready && !running.selection && (!running.conversationId || initialSettings)) {
      running.conversationId = id;
      if (initialSettings) {
        running.initialSettings = initialSettings;
        running.model = initialSettings.model;
        running.effort = initialSettings.effort;
      }
      writes = writes.then(() => runStore.saveRun(running)).catch(() => {
        signals.add("progress_not_saved");
        warnings.add("The live conversation link could not be saved.");
      });
    }
  };
  const onEvent = (event) => {
    if (event.type === "status") {
      for (const code of permissionDiagnosticsOf([event.permissionDiagnostic]) ?? []) diagnostics.add(code);
      for (const code of runSignalsOf([event.runSignal]) ?? []) signals.add(code);
    }
    if (event.type === "init" || event.type === "result") {
      const confirmed3 = event.provider === provider && (!running.selection || ready) ? confirmation(event) : void 0;
      event = { ...event, model: confirmed3?.model, effort: confirmed3?.effort };
      associate(event.conversationId, event.type === "init" ? confirmed3 : void 0);
    }
    const safe = summarizeEvent(event);
    if (safe) {
      writes = writes.then(() => runStore.appendEventLog(runId, safe)).catch(() => {
        signals.add("progress_not_saved");
        warnings.add("A local activity update could not be saved.");
      });
    }
    const update = Promise.all([
      observe(() => request.onEvent?.(event)),
      observe(() => taskSync?.onProgress?.(ctx, event), true)
    ]).then(() => {
      pending.delete(update);
    });
    pending.add(update);
  };
  const permissionEvent = (state, permissionDiagnostic2) => onEvent({
    type: "status",
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    provider,
    stepType: "permission",
    state,
    permissionDiagnostic: permissionDiagnostic2
  });
  const onPermission = request.onPermission ? async (action, actionSignal) => {
    if (signal?.aborted || actionSignal.aborted) {
      diagnostics.add("turn_stopping");
      permissionEvent("denied", "turn_stopping");
      return "deny";
    }
    if (running.selection && !ready || mismatchedSession || running.conversationId !== action.conversationId || action.cwd !== cwd) {
      diagnostics.add("session_unverified");
      permissionEvent("denied", "session_unverified");
      return "deny";
    }
    permissionEvent("waiting");
    let allowed = false;
    try {
      const decision = await request.onPermission(action, actionSignal);
      allowed = decision === "allow_once" && !signal?.aborted && !actionSignal.aborted;
    } catch {
    }
    permissionEvent(allowed ? "allowed" : "denied");
    return allowed ? "allow_once" : "deny";
  } : void 0;
  const before = await capturePreRunGitSnapshot(cwd);
  const changes = await snapshotChanges(before.repoRoot);
  let blocked = [];
  let failure;
  let adapterResult;
  const claimSwitch = continuation?.claimSwitch;
  if (claimSwitch) await claimSwitch(running);
  let started = false;
  try {
    if (claimSwitch) signal?.throwIfAborted();
    await taskSync?.onStart?.(ctx);
    started = true;
    if (claimSwitch) {
      if (running.taskId !== ctx.taskId || running.spaceId !== ctx.spaceId || running.agentSessionId !== ctx.agentSessionId) {
        throw new Error("The linked task changed after the switch claim.");
      }
    } else {
      Object.assign(running, { taskId: ctx.taskId, spaceId: ctx.spaceId, agentSessionId: ctx.agentSessionId });
      await runStore.withSelectionLock(running, () => runStore.saveRun(running));
    }
    signal?.throwIfAborted();
    adapterResult = await withGitGuard(async (guard) => {
      const extraEnv = buildGuardedExtraEnv(guard.binDir, guard.buildEnv(process.env), request.extraEnv);
      try {
        signal?.throwIfAborted();
        return await registry2.run(provider, {
          prompt: wrapEditOnlyPrompt(request.prompt, resolvedSkills.block),
          cwd,
          model,
          effort,
          mode,
          signal,
          onPermission,
          beforePrompt,
          extraEnv,
          allowShell: request.allowShell,
          conversationId: request.conversationId,
          addDirs: request.addDirs,
          timeoutSeconds: request.timeoutSeconds,
          jsonSchema: request.jsonSchema,
          sandbox: request.sandbox
        }, onEvent);
      } finally {
        blocked = await guard.readBlockedAttempts();
      }
    }, {
      ...deps.gitGuardOptions,
      protectedRepoRoot: deps.gitGuardOptions?.protectedRepoRoot !== void 0 ? deps.gitGuardOptions.protectedRepoRoot : before.repoRoot,
      protectedGitCommonDir: deps.gitGuardOptions?.protectedGitCommonDir !== void 0 ? deps.gitGuardOptions.protectedGitCommonDir : before.gitCommonDir
    });
    associate(adapterResult.conversationId);
    if (mismatchedSession || adapterResult.provider !== provider) {
      throw new Error("The provider returned a different conversation. The original link was preserved.");
    }
  } catch (error3) {
    if (!claimSwitch && !started) throw error3;
    failure = error3 instanceof Error ? error3 : new Error("The external turn failed.");
    adapterResult = {
      provider,
      status: "error",
      exitCode: null,
      response: "",
      stderr: "",
      error: failure.message,
      durationSeconds: (Date.now() - startedMs) / 1e3,
      toolCalls: [],
      deniedActions: [],
      warnings: [],
      rawEventsCount: 0
    };
  }
  const gitAudit = summarizeAudit(await capturePostRunGitAudit(cwd, before, blocked));
  const changesVerified = await summarizeChanges(gitAudit, changes);
  await Promise.all([writes, ...pending]);
  if (!changesVerified) warnings.add("File changes could not be verified. Review the workspace manually.");
  const confirmed2 = running.selection && !ready ? void 0 : confirmation(adapterResult);
  adapterResult = {
    ...adapterResult,
    model: confirmed2?.model,
    effort: confirmed2?.effort,
    ...!confirmed2 && adapterResult.status === "success" ? {
      status: "error",
      error: "ACP did not confirm the requested model or effort. Review any partial work."
    } : {},
    conversationId: running.conversationId,
    warnings: [...adapterResult.warnings, ...warnings],
    ...signal?.aborted ? {
      status: "cancelled",
      error: "Stopped. Review any partial work before continuing."
    } : {}
  };
  const status = gitAudit.policyViolation ? "policy_violation" : adapterResult.status;
  const error2 = gitAudit.policyViolation ? `Git edit-only policy violation: ${gitChange(gitAudit)}. Stop and review the repository before continuing.` : adapterResult.error;
  const record2 = {
    ...running,
    ownerPid: void 0,
    model: adapterResult.model,
    effort: adapterResult.effort,
    status,
    gitAudit,
    changesVerified,
    finishedAt: (/* @__PURE__ */ new Date()).toISOString(),
    durationMs: Date.now() - startedMs,
    usage: adapterResult.usage,
    toolCalls: adapterResult.toolCalls.map(summarizeTool),
    deniedActions: adapterResult.deniedActions.map(({ action, reason, check: check2, editShape }) => {
      const safeReason = isPermissionDenialReason(reason) ? reason : void 0;
      const detail = permissionDenialDetailOf(safeReason, { check: check2, editShape }, action, { provider });
      return {
        action: "Denied action",
        ...safeReason && { reason: safeReason },
        ...detail
      };
    }),
    permissionDiagnostics: permissionDiagnosticsOf([
      ...diagnostics,
      ...request.permissionDiagnostics?.() ?? [],
      ...adapterResult.deniedActions.map((action) => action.reason)
    ]),
    runSignals: runSignalsOf([...signals, ...adapterResult.signals ?? []]),
    warnings: [...warnings],
    error: !error2 ? void 0 : status === "policy_violation" ? error2 : failure && error2 !== "The provider returned a different conversation. The original link was preserved." ? `Turn ended: ${status}. Review the agent for details.` : redactSecrets(error2).slice(0, 500),
    authRequired: adapterResult.authRequired,
    policyViolation: gitAudit.policyViolation
  };
  const result = {
    runId,
    status,
    gitAudit,
    logPath,
    adapterResult,
    record: { ...record2, error: error2 }
  };
  try {
    await runStore.withSelectionLock(record2, () => runStore.saveRun(record2));
  } finally {
    if (failure && status === "error") {
      await observe(() => taskSync?.onError?.(ctx, failure, result), true);
    } else {
      await observe(() => taskSync?.onComplete?.(ctx, result), true);
    }
  }
  if (taskSync?.hasErrors?.()) signals.add("sync_failed");
  const finalSignals = runSignalsOf([...record2.runSignals ?? [], ...signals]);
  if (JSON.stringify(finalSignals) !== JSON.stringify(record2.runSignals)) {
    record2.runSignals = result.record.runSignals = finalSignals;
    await runStore.withSelectionLock(record2, () => runStore.saveRun(record2));
  }
  if (failure && status === "error") throw failure;
  return result;
}

// src/mcp/delegation.ts
init_diagnostics();
init_settings();
import { realpath as realpath7 } from "node:fs/promises";

// src/workstream/space.ts
import { execFile as execFile7 } from "node:child_process";
import { mkdtemp as mkdtemp2, rm as rm3, writeFile as writeFile4 } from "node:fs/promises";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join14 } from "node:path";
var RevisionConflictError = class extends Error {
  spaceId;
  path;
  documentId;
  baseVersion;
  currentVersion;
  savedEditPath;
  rawMetadata;
  constructor(params) {
    super(
      params.message ?? `Revision conflict writing '${params.path}' in space '${params.spaceId}'` + (params.baseVersion || params.currentVersion ? ` (expected version ${params.baseVersion ?? "?"}, current version ${params.currentVersion ?? "?"})` : "")
    );
    this.name = "RevisionConflictError";
    this.spaceId = params.spaceId;
    this.path = params.path;
    this.documentId = params.documentId;
    this.baseVersion = params.baseVersion;
    this.currentVersion = params.currentVersion;
    this.savedEditPath = params.savedEditPath;
    this.rawMetadata = params.rawMetadata;
  }
};
function defaultExecCommand(command, args, options = {}) {
  return new Promise((resolve12) => {
    execFile7(
      command,
      [...args],
      {
        cwd: options.cwd,
        env: options.env ?? process.env,
        timeout: options.timeoutMs ?? 3e4,
        maxBuffer: 10 * 1024 * 1024
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve12({
            exitCode: 0,
            stdout: stdout ?? "",
            stderr: stderr ?? ""
          });
          return;
        }
        const execErr = err;
        const numericExit = typeof execErr.code === "number" ? execErr.code : null;
        resolve12({
          exitCode: numericExit,
          stdout: stdout ?? "",
          stderr: stderr ?? "",
          error: numericExit === null ? execErr : void 0
        });
      }
    );
  });
}
function tryParseJson(text2) {
  const trimmed = text2.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split(/\r?\n/).reverse();
    for (const line of lines) {
      const candidate = line.trim();
      if (!candidate.startsWith("{")) continue;
      try {
        return JSON.parse(candidate);
      } catch {
      }
    }
    return null;
  }
}
function extractCliErrorPayload(res) {
  const fromStdout = tryParseJson(res.stdout);
  if (fromStdout && typeof fromStdout === "object") {
    return fromStdout;
  }
  const fromStderr = tryParseJson(res.stderr);
  if (fromStderr && typeof fromStderr === "object") {
    return fromStderr;
  }
  return null;
}
function getErrorReason(payload) {
  if (!payload) return void 0;
  const metaReason = payload.metadata?.reason;
  if (typeof metaReason === "string" && metaReason) return metaReason;
  if (typeof payload.reason === "string" && payload.reason) return payload.reason;
  return void 0;
}
function isNotFoundError(res, payload) {
  const reason = (getErrorReason(payload) ?? "").toLowerCase();
  if (reason === "not_found" || reason === "document_not_found" || reason === "doc_not_found" || reason === "missing") {
    return true;
  }
  const combined = `${payload?.error ?? ""}
${res.stderr}
${res.stdout}`;
  return /\b(?:not\s+found|no\s+such\s+document|document\s+does\s+not\s+exist|404)\b/i.test(
    combined
  );
}
function isRevisionConflict(res, payload) {
  const reason = (getErrorReason(payload) ?? "").toLowerCase();
  if (reason === "revision_conflict" || reason === "version_conflict") {
    return true;
  }
  const combined = `${payload?.error ?? ""}
${res.stderr}
${res.stdout}`;
  return /revision_conflict|version\s+conflict|expected\s+version/i.test(
    combined
  );
}
function runDroidSpace(args, options = {}) {
  const binary = options.droidBinary ?? "droid";
  const runner = options.execCommand ?? defaultExecCommand;
  return runner(binary, ["space", ...args], {
    cwd: options.cwd,
    env: options.env ?? process.env,
    timeoutMs: options.timeoutMs ?? 3e4
  });
}
async function discoverActiveSpaceId(explicitSpaceId, options = {}) {
  const explicit = explicitSpaceId?.trim();
  if (explicit) {
    return explicit;
  }
  const env = options.env ?? process.env;
  const fromEnv = env.FBE_SPACE_ID?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  const statusArgs = ["status"];
  const sessionId = options.sessionId?.trim();
  if (sessionId) {
    statusArgs.push("--session", sessionId);
  }
  const res = await runDroidSpace(statusArgs, options);
  if (res.error || res.exitCode !== 0) {
    const payload = extractCliErrorPayload(res);
    const reason = getErrorReason(payload);
    if (reason === "session_unknown") {
      return null;
    }
    return null;
  }
  const parsed = tryParseJson(res.stdout);
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  if (sessionId && parsed.sessionId !== void 0 && parsed.sessionId !== sessionId) return null;
  if (parsed.spaces !== void 0 && !Array.isArray(parsed.spaces)) return null;
  const candidates = /* @__PURE__ */ new Set();
  if (typeof parsed.spaceId === "string" && parsed.spaceId.trim()) candidates.add(parsed.spaceId.trim());
  for (const space of parsed.spaces ?? []) {
    const candidate = space?.spaceId ?? space?.id;
    if (typeof candidate !== "string" || !candidate.trim()) return null;
    candidates.add(candidate.trim());
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}
async function getSpaceDoc(spaceId, path, options = {}) {
  const res = await runDroidSpace(["doc", "get", spaceId, "--path", path], options);
  if (res.error) {
    throw new Error(
      `Failed to invoke droid space doc get for '${path}': ${res.error.message}`
    );
  }
  const payload = extractCliErrorPayload(res);
  if (res.exitCode !== 0) {
    if (isNotFoundError(res, payload)) {
      return null;
    }
    const detail = payload?.error ?? (res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`);
    throw new Error(
      `droid space doc get failed for '${path}' in space '${spaceId}': ${detail}`
    );
  }
  const parsed = tryParseJson(res.stdout);
  if (!parsed || typeof parsed !== "object") {
    throw new Error(
      `droid space doc get returned non-JSON output for '${path}' in space '${spaceId}'.`
    );
  }
  if (parsed.spaceId !== void 0 && parsed.spaceId !== spaceId || parsed.path !== void 0 && parsed.path !== path) {
    throw new Error("The document does not match the requested space and path.");
  }
  const documentId = String(parsed.documentId ?? parsed.id ?? "");
  const version2 = parsed.version !== void 0 && parsed.version !== null ? String(parsed.version) : "";
  const body = typeof parsed.body === "string" ? parsed.body : "";
  if (!documentId || !version2) {
    throw new Error(
      `droid space doc get response missing id or version for '${path}'.`
    );
  }
  return {
    documentId,
    version: version2,
    path: parsed.path ?? path,
    body,
    raw: parsed
  };
}
async function writeSpaceDoc(spaceId, path, content, optimistic, options = {}) {
  const tempDir = await mkdtemp2(join14(tmpdir2(), "fbe-space-doc-"));
  const tempFile = join14(tempDir, "payload.txt");
  try {
    await writeFile4(tempFile, content, "utf8");
    const args = ["doc", "write", spaceId, path, "--file", tempFile];
    if (content.length === 0) {
      args.push("--allow-empty");
    }
    if (optimistic) {
      args.push(
        "--document-id",
        optimistic.documentId,
        "--expected-version",
        String(optimistic.expectedVersion)
      );
    }
    const res = await runDroidSpace(args, options);
    if (res.error) {
      throw new Error(
        `Failed to invoke droid space doc write for '${path}': ${res.error.message}`
      );
    }
    const payload = extractCliErrorPayload(res);
    if (res.exitCode !== 0) {
      if (isRevisionConflict(res, payload)) {
        const meta = payload?.metadata;
        const docId = meta?.documentId ?? payload?.documentId ?? optimistic?.documentId;
        const baseVer = meta?.baseVersion ?? payload?.baseVersion ?? optimistic?.expectedVersion;
        const curVer = meta?.currentVersion ?? payload?.currentVersion;
        const savedPath = meta?.savedEditPath ?? payload?.savedEditPath;
        throw new RevisionConflictError({
          spaceId,
          path,
          message: payload?.error,
          documentId: docId !== void 0 ? String(docId) : void 0,
          baseVersion: baseVer !== void 0 ? String(baseVer) : void 0,
          currentVersion: curVer !== void 0 ? String(curVer) : void 0,
          savedEditPath: typeof savedPath === "string" ? savedPath : void 0,
          rawMetadata: meta
        });
      }
      const detail = payload?.error ?? (res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`);
      throw new Error(
        `droid space doc write failed for '${path}' in space '${spaceId}': ${detail}`
      );
    }
    const parsed = tryParseJson(res.stdout);
    const documentId = String(
      parsed?.documentId ?? parsed?.id ?? optimistic?.documentId ?? ""
    );
    const version2 = parsed?.version !== void 0 && parsed?.version !== null ? String(parsed.version) : "";
    return {
      documentId,
      version: version2,
      path: parsed?.path ?? path,
      raw: parsed ?? void 0
    };
  } finally {
    await rm3(tempDir, { recursive: true, force: true });
  }
}
async function updateJsonSpaceDoc(spaceId, path, mutator, maxRetries = 3, options = {}) {
  const totalAttempts = Math.max(1, maxRetries + 1);
  let lastError;
  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    const existing = await getSpaceDoc(spaceId, path, options);
    let current2 = null;
    if (existing !== null) {
      try {
        current2 = JSON.parse(existing.body);
      } catch (err) {
        throw new Error(
          `Existing space document '${path}' in space '${spaceId}' is not valid JSON: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    const nextValue = await mutator(current2);
    const serialized = `${JSON.stringify(nextValue, null, 2)}
`;
    try {
      const writeResult = await writeSpaceDoc(
        spaceId,
        path,
        serialized,
        existing ? {
          documentId: existing.documentId,
          expectedVersion: existing.version
        } : void 0,
        options
      );
      return { value: nextValue, writeResult, attempts: attempt };
    } catch (err) {
      if (err instanceof RevisionConflictError && attempt < totalAttempts) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Failed to update JSON document '${path}' after ${totalAttempts} attempts.`);
}

// src/workstream/task-sync.ts
init_types2();
var PROVIDER_DISPLAY_NAMES = {
  antigravity: "Antigravity",
  grok: "Grok",
  codex: "Codex",
  claude: "Claude Code"
};
var PROVIDER_AGENT_LABELS = {
  antigravity: "[Antigravity]",
  grok: "[Grok]",
  codex: "[Codex]",
  claude: "[Claude]"
};
var PROVIDER_CODES = {
  antigravity: "AGY",
  grok: "GROK"
};
function getDisplayName(provider, override) {
  if (override?.trim()) return override.trim();
  return PROVIDER_DISPLAY_NAMES[provider.toLowerCase()] ?? provider.charAt(0).toUpperCase() + provider.slice(1);
}
function getAgentLabel(provider, displayName, optionOverride, ctxLabel) {
  if (optionOverride && isValidAgentLabel(optionOverride)) {
    return optionOverride;
  }
  if (ctxLabel && isValidAgentLabel(ctxLabel)) {
    return ctxLabel;
  }
  const known = PROVIDER_AGENT_LABELS[provider.toLowerCase()];
  if (known) return known;
  const sanitized = displayName.replace(/[\[\]]/g, "").trim() || "External";
  return `[${sanitized}]`;
}
function getProviderCode(provider) {
  const known = PROVIDER_CODES[provider.toLowerCase()];
  if (known) return known;
  const cleaned = provider.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return cleaned || "EXT";
}
function generateWorkstreamTaskId(provider, runId) {
  const code = getProviderCode(provider);
  const short = runId.replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase() || "RUN";
  return `TASK-${code}-${short}`;
}
function ensureDocumentLink(existingLinks, docPath, label, sessionId) {
  const links = Array.isArray(existingLinks) ? existingLinks.map((item) => ({ ...item })) : [];
  if (sessionId) {
    const hasSession = links.some((l) => l.session_id === sessionId);
    if (!hasSession) {
      links.push({ session_id: sessionId });
    }
  }
  const existingDocLink = links.find((l) => {
    const doc = l.document;
    return doc && typeof doc === "object" && doc.path === docPath;
  });
  if (!existingDocLink) {
    links.push({
      document: {
        path: docPath,
        label
      }
    });
  }
  return links;
}
function appendStatusHistory(existingHistory, prevStatus, prevStage, nextStatus, nextStage, at) {
  const history = Array.isArray(existingHistory) ? [...existingHistory] : [];
  if (history.length > 0 && prevStatus === nextStatus && prevStage === nextStage) {
    return history;
  }
  const entry = {
    to: nextStatus,
    at,
    stage: nextStage
  };
  if (prevStatus && prevStatus !== nextStatus) {
    entry.from = prevStatus;
  }
  history.push(entry);
  return history;
}
function outcome(result) {
  switch (result?.status) {
    case "success":
      if (result.gitAudit.changedFiles.length) {
        return { stage: "ready-for-review", text: "Ready for review. Check the working-tree changes before committing.", status: "in_review" };
      }
      return { stage: "completed", text: "Turn complete. Review the response in the linked agent.", status: "in_review" };
    case "cancelled":
      return { stage: "stopped", text: "Stopped. Review any partial work before continuing.", status: "canceled" };
    case "denied":
      return { stage: "denied", text: "Action denied. Review the request in the agent before a scoped retry." };
    case "partial":
      return { stage: "partial", text: "Partial result. Review completed actions before retrying outstanding work." };
    case "policy_violation":
      return { stage: "policy-violation", text: "Stop: Git policy violation. Inspect the repository before continuing." };
    case "auth_required":
      return { stage: "authentication-required", text: "Requires an authorized local account. Ask the user to check the selected CLI before retrying." };
    case "timeout":
      return { stage: "timeout", text: "Timed out. Review partial work before retrying." };
    default:
      return { stage: "error", text: "Turn failed. Review the agent for the next step and check for partial edits." };
  }
}
function confirmedSettings(result) {
  const { model, effort } = result?.record ?? {};
  return {
    model: isSafeModelId(model) ? model : null,
    effort: isSafeEffort(effort) ? effort : null
  };
}
function renderUpdate(title, startedAt, message, actions, result) {
  const lines = [`## ${title} \xB7 ${startedAt}`, "", message, ""];
  if (result) {
    const { gitAudit, record: record2, adapterResult } = result;
    const { model, effort } = confirmedSettings(result);
    const settings = [model && `model \`${model}\``, effort && `effort \`${effort}\``].filter(Boolean);
    if (settings.length) lines.push(`ACP confirmed ${settings.join(" and ")}.`, "");
    else if (record2.requestedModel || record2.requestedEffort) lines.push("Requested settings were not confirmed by ACP.", "");
    if (record2.changesVerified) {
      const count = gitAudit.changedFiles.length;
      lines.push(`**${count} ${count === 1 ? "file" : "files"} changed during the turn**`);
      for (const file of gitAudit.changedFiles.slice(0, 30)) {
        lines.push(`- \`${file.replace(/[\x00-\x1f\x7f`]/g, "?").slice(0, 200)}\``);
      }
      if (gitAudit.changedFiles.length > 30) lines.push("- More paths are available in the local audit.");
    } else {
      lines.push("File changes could not be verified. Review the workspace manually.");
    }
    if (gitAudit.isGitRepo) {
      const nextStep = gitAudit.policyViolation ? "Do not commit." : "No new commit observed.";
      lines.push("", `Git ${gitChange(gitAudit)}. ${nextStep}`);
    }
    lines.push(`Recorded blocked Git attempts: ${gitAudit.blockedGitCommands.length}.`);
    if (record2.provider === "codex") {
      lines.push("The Codex sandbox may prevent writes to the temporary guard log. An empty log is inconclusive about attempts or interception.");
    }
    if (adapterResult.deniedActions.length) {
      lines.push(`Denied actions: ${adapterResult.deniedActions.length}.`);
    }
    lines.push("");
  }
  if (actions.length) lines.push("**Recent activity**", "", ...actions.map((item) => `- ${item}`));
  return `${lines.join("\n").trimEnd()}
`;
}
function createWorkstreamTaskSync(options = {}) {
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const spaceOptions = options.spaceOptions ?? {};
  const summary = {
    enabled: false,
    taskCreated: false,
    progressUpdates: 0,
    errors: []
  };
  let startedAt = "";
  let generated = false;
  let lastProgress = 0;
  let displayName = "";
  let title = "";
  let logMeta;
  let previous;
  let writes = Promise.resolve();
  const actions = [];
  const tools = /* @__PURE__ */ new Map();
  const recordError = (context) => {
    if (!summary.errors.includes(context)) summary.errors.push(context);
  };
  async function updateTask(ctx, stage, status, result, initial = false) {
    const { taskPath, runLogPath } = summary;
    if (!ctx.taskId || !ctx.spaceId || !taskPath || !runLogPath) return;
    const { taskId, spaceId } = ctx;
    let created = false;
    const saved = await updateJsonSpaceDoc(
      spaceId,
      taskPath,
      (current2) => {
        const timestamp = now().toISOString();
        if (!current2 && !generated || current2 && current2.id !== taskId) {
          throw new Error("The requested task does not exist in this space.");
        }
        if (ctx.requireExistingLink && (!current2 || !["todo", "in_progress", "in_review"].includes(current2.status) || !ctx.agentSessionId || !current2.links?.some((link) => link.session_id === ctx.agentSessionId))) {
          throw new Error("The original wrapper is no longer linked to an active task.");
        }
        if (initial && generated && current2 || !initial && current2?.fields?.harness_turn_started_at !== startedAt) {
          throw new Error("Another turn now owns this task.");
        }
        created = !current2;
        const base = current2 ?? {
          id: taskId,
          title,
          created_at: timestamp,
          created_by_session_id: ctx.agentSessionId ?? null,
          notes: options.taskNotes ?? `Delegated to ${displayName} under the edit-only Git guard.`
        };
        const nextStage = `${ctx.provider}-${stage}`;
        return {
          ...base,
          status,
          updated_at: timestamp,
          stage: nextStage,
          links: ensureDocumentLink(current2?.links, runLogPath, `${displayName} activity`, ctx.agentSessionId),
          fields: {
            ...current2?.fields,
            harness: ctx.provider,
            ...confirmedSettings(result),
            harness_turn_started_at: startedAt,
            last_run_status: result?.status ?? (stage === "error" ? "error" : "running"),
            changed_files_count: result?.record.changesVerified ? result.gitAudit.changedFiles.length : null,
            policy_violation: result?.gitAudit.policyViolation ?? null,
            denied_actions_count: result?.adapterResult.deniedActions.length ?? null
          },
          status_history: appendStatusHistory(
            current2?.status_history,
            current2?.status,
            current2?.stage,
            status,
            nextStage,
            timestamp
          )
        };
      },
      3,
      spaceOptions
    );
    summary.taskVersion = saved.writeResult.version;
    if (initial) summary.taskCreated = created;
  }
  async function writeActivity(ctx, body) {
    if (!ctx.spaceId || !summary.runLogPath) return;
    if (previous === void 0) {
      const existing = await getSpaceDoc(ctx.spaceId, summary.runLogPath, spaceOptions);
      previous = existing?.body ?? "";
      if (existing) logMeta = { documentId: existing.documentId, expectedVersion: existing.version };
    }
    const content = previous ? `${body}
---

${previous}` : body;
    const saved = await writeSpaceDoc(ctx.spaceId, summary.runLogPath, content, logMeta, spaceOptions);
    logMeta = { documentId: saved.documentId, expectedVersion: saved.version };
    summary.runLogVersion = saved.version;
  }
  function enqueue(ctx, message, stage, status = "in_progress", result, progress = false) {
    const body = renderUpdate(displayName, startedAt, message, actions, result);
    writes = writes.then(async () => {
      if (stage) {
        try {
          await updateTask(ctx, stage, status, result);
        } catch {
          recordError("Could not update the linked task. Check for newer activity.");
          if (ctx.requireExistingLink) return;
        }
      }
      try {
        await writeActivity(ctx, body);
        if (progress) summary.progressUpdates++;
      } catch {
        recordError("Could not update the activity log. Check the task and space access.");
      }
    });
    return writes;
  }
  function finish(ctx, result) {
    if (!summary.enabled) return;
    const { stage, text: text2, status } = outcome(result);
    return enqueue(ctx, text2, stage, status, result);
  }
  const hooks = {
    hasErrors: () => summary.errors.length > 0,
    async onStart(ctx) {
      const supplied = ctx.taskId ?? options.taskId;
      try {
        for (const key of ["spaceId", "taskId", "agentSessionId"]) {
          if (ctx[key] && options[key] && ctx[key] !== options[key]) {
            throw new Error("Workstream target does not match the conversation.");
          }
        }
        const env = spaceOptions.env ?? process.env;
        ctx.agentSessionId ??= options.agentSessionId?.trim() || spaceOptions.sessionId?.trim() || env.FACTORY_SESSION_ID?.trim() || void 0;
        const spaceId = await discoverActiveSpaceId(ctx.spaceId ?? options.spaceId, {
          ...spaceOptions,
          sessionId: ctx.agentSessionId
        });
        if (!spaceId) {
          summary.reason = "no_active_space";
          if (supplied !== void 0) throw new Error("No unambiguous task space.");
          return;
        }
        if (supplied === void 0 && !options.createTask) {
          summary.reason = "no_task_target";
          return;
        }
        const taskId = supplied?.trim() ?? generateWorkstreamTaskId(ctx.provider, ctx.runId);
        generated = supplied === void 0;
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) {
          summary.reason = "invalid_task_id";
          throw new Error("Invalid task ID.");
        }
        summary.taskPath = `tasks/${taskId}/task.json`;
        summary.runLogPath = `tasks/${taskId}/harness-run.md`;
        displayName = getDisplayName(ctx.provider, options.displayName);
        const label = getAgentLabel(ctx.provider, displayName, ctx.agentLabel, options.agentLabel);
        title = formatHarnessAgentTitle(label, options.taskTitle?.trim() || "Delegated task");
        startedAt = now().toISOString();
        await updateTask({ ...ctx, taskId, spaceId }, "running", "in_progress", void 0, true);
        ctx.taskId = summary.taskId = taskId;
        ctx.spaceId = summary.spaceId = spaceId;
        summary.enabled = true;
        await enqueue(ctx, "Working under the edit-only Git guard. Vendor rules may allow or deny actions without a prompt.");
      } catch {
        summary.enabled = false;
        const message = "Could not verify the linked task. Check its ID, space and agent before retrying.";
        recordError(message);
        throw new Error(message);
      }
    },
    onProgress(ctx, event) {
      if (!summary.enabled) return;
      let text2;
      let stage;
      if (event.type === "tool_start" || event.type === "tool_end") {
        const name = activity(event.toolName, event.parameters);
        const key = event.stepIndex;
        if (event.type === "tool_start") {
          if (key !== void 0) tools.set(key, name);
          text2 = `${name} (requested)`;
        } else {
          const label = event.parameters?.command || key === void 0 ? name : tools.get(key) ?? name;
          if (key !== void 0) tools.delete(key);
          text2 = `${label} (${event.error ? "failed" : "completed"})`;
        }
      } else if (event.type === "status" && event.state === "planning") {
        text2 = "Planning the next steps.";
      } else if (event.type === "status" && event.stepType === "permission") {
        if (event.state === "waiting") {
          text2 = "Waiting for a decision in the linked agent.";
          stage = "waiting-for-approval";
        } else if (event.state === "denied" || event.state === "allowed") {
          text2 = event.state === "denied" ? "Action denied." : "One action approved.";
          stage = "running";
        } else return;
      } else return;
      actions.push(text2);
      if (actions.length > 20) actions.shift();
      const time3 = now().getTime();
      if (!stage && time3 - lastProgress < (options.progressThrottleMs ?? 3e3)) return;
      lastProgress = time3;
      return enqueue(ctx, text2, stage, "in_progress", void 0, true);
    },
    onComplete: finish,
    onError(ctx, _error, partial2) {
      return finish(ctx, partial2);
    }
  };
  return {
    hooks,
    getSummary: () => ({ ...summary, errors: [...summary.errors] })
  };
}

// src/mcp/delegation.ts
async function prepareDelegation(args, registry2, runStore, spaceOptions, probe, factoryAttested = false, signal) {
  const cwd = await realpath7(args.cwd ?? process.cwd());
  const adapter = await selectProvider(registry2, args.provider, probe, cwd, signal);
  launchArgs(adapter, { ...args, cwd });
  const conversationId = args.conversationId;
  const target = {
    cwd,
    provider: adapter.id,
    spaceId: args.workstreamSpaceId,
    taskId: args.workstreamTaskId,
    agentSessionId: args.agentSessionId
  };
  let previousBinding;
  if (conversationId !== void 0) {
    const previous = await runStore.resolveConversation({
      ...target,
      conversationId,
      sandbox: args.sandbox,
      model: args.model,
      effort: args.effort,
      allowOwnershipTransfer: !!args.agentSessionId && (factoryAttested || args.agentSessionId === (spaceOptions?.env ?? process.env).FACTORY_SESSION_ID)
    });
    target.spaceId ??= previous.spaceId;
    target.taskId ??= previous.taskId;
    target.agentSessionId ??= previous.agentSessionId;
    previousBinding = { spaceId: previous.spaceId, taskId: previous.taskId, agentSessionId: previous.agentSessionId };
  }
  if ((target.taskId || args.createWorkstreamTask) && !target.spaceId) {
    const spaceId2 = await discoverActiveSpaceId(target.spaceId, {
      ...spaceOptions,
      sessionId: target.agentSessionId ?? spaceOptions?.sessionId ?? (spaceOptions?.env ?? process.env).FACTORY_SESSION_ID
    });
    if (!spaceId2) {
      throw new Error("Cannot identify a single Workstream space. Specify workstreamSpaceId (CLI: --space-id) before delegating.");
    }
    target.spaceId = spaceId2;
  }
  const { taskId, spaceId, agentSessionId } = target;
  const sync = taskId || args.createWorkstreamTask ? createWorkstreamTaskSync({
    taskId,
    spaceId,
    agentSessionId,
    createTask: !taskId && args.createWorkstreamTask,
    taskTitle: args.workstreamTaskTitle,
    displayName: adapter.displayName,
    agentLabel: adapter.agentLabel,
    spaceOptions
  }) : void 0;
  return { target, sync, agentLabel: adapter.agentLabel, previousBinding };
}
var CODEX_LOG_WARNING = "Codex sandbox may block the temporary guard log; an empty log is inconclusive.";
function runWarnings(provider, warnings = []) {
  return provider === "codex" && !warnings.includes(CODEX_LOG_WARNING) ? [...warnings, CODEX_LOG_WARNING] : warnings;
}
function publicAudit(audit, cwd) {
  const { diffStat, unauthorizedCommits, dirtyBefore, repoRoot, headBefore, headAfter, ...rest } = audit;
  const showHeads = audit.headChanged || audit.policyViolation;
  return {
    ...rest,
    ...repoRoot && repoRoot !== cwd ? { repoRoot } : {},
    ...showHeads ? { headBefore, headAfter } : {},
    ...dirtyBefore ? { dirtyBefore: true } : {},
    ...diffStat ? { diffStat } : {},
    ...unauthorizedCommits?.length ? { unauthorizedCommits } : {},
    recordedBlockedGitAttempts: audit.blockedGitCommands?.length ?? null
  };
}
function publicRecord(record2) {
  if (!record2.protocol) {
    const { runId, provider, cwd, conversationId, startedAt, status, logPath } = record2;
    return {
      runId,
      provider,
      cwd,
      conversationId,
      startedAt,
      status,
      logPath,
      protocol: null,
      warnings: runWarnings(provider),
      nextStep: "Legacy logs preserved. Start a new ACP conversation explicitly."
    };
  }
  const { ownerPid, prompt, response, initialSettings, selection: selection2, finishedAt, policyViolation, sandbox, ...summary } = record2;
  const deniedActions = Array.isArray(summary.deniedActions) ? summary.deniedActions.map(({ action, reason, check: check2, editShape }) => {
    const safeReason = isPermissionDenialReason(reason) ? reason : void 0;
    const detail = permissionDenialDetailOf(
      safeReason,
      { check: check2, editShape },
      action,
      { provider: record2.provider, allowAnonymizedAction: true }
    );
    return {
      action: "Denied action",
      ...safeReason && { reason: safeReason },
      ...detail
    };
  }) : void 0;
  const warnings = runWarnings(record2.provider, record2.warnings);
  return {
    ...summary,
    ...sandbox ? { sandbox: true } : {},
    ...policyViolation ? { policyViolation: true } : {},
    ...finishedAt && summary.durationMs == null ? { finishedAt } : {},
    ...deniedActions !== void 0 && { deniedActions },
    ...warnings.length > 0 && { warnings },
    ...record2.gitAudit && { gitAudit: publicAudit(record2.gitAudit, record2.cwd) }
  };
}

// src/cli/main.ts
var CLI_VERSION = "0.5.5";
var DEFAULT_IO = {
  stdout: (text2) => process.stdout.write(text2),
  stderr: (text2) => process.stderr.write(text2)
};
function findBinaryOnPath(name) {
  const pathVal = process.env.PATH ?? "";
  for (const dir of pathVal.split(delimiter7)) {
    if (!dir) continue;
    const candidate = join15(dir, name);
    try {
      accessSync5(candidate, constants6.X_OK);
      return candidate;
    } catch {
    }
  }
  return null;
}
function getHelpText() {
  return `fbe (factory-external-acp v${CLI_VERSION})
Delegate scoped edits over ACP with Git guards and Factory Workstreams task sync.
Vendor rules may permit edits or commands without asking. CLI permission requests
are denied. Only supported providers can request one-time decisions in Factory.
No-escalation providers deny every request. Use Droid for read-only work.

Usage:
  fbe <command> [options]

Commands:
  doctor                          Check harness binaries, git, droid CLI, and active Workstream space
  models [--provider <id>]        List models for an available harness
  run [options] <prompt>          Run a delegated task with edit-only git guard active
  continue -c <id> [opts] <prompt> Continue an existing harness conversation
  status [runId] [--limit <n>]    Show details for one run or list recent runs
  audit [options]                 Audit git working tree and optional commit message/command

Run / Continue Options:
  --provider <id>                 Provider ID from doctor; keep it on follow-ups
  --cwd <dir>                     Workspace directory (default: current directory)
  --model <id>                    Model ID (see \`fbe models\`)
  --effort <level>                Only if supported by the ACP session
  --mode <mode>                   Only if supported. Omit for ordinary edits. No read-only, ask, auto or edit-and-run.
  --conversation, -c <id>         Conversation ID to resume (required for \`continue\`)
  --add-dir <dir>                 Request an additional directory if supported (repeatable)
  --timeout <seconds>             Timeout in seconds
  --sandbox[=true|false]          Request a supported CLI sandbox. Omit to inherit. No downgrades.
  --skill <name>                  Forward an installed Factory skill for this turn (repeatable)
  --no-skills                     Disable automatic acp-default Factory skill forwarding
  --space-id <id>                 Explicit Workstream space ID
  --task-id <id>                  Workstream task ID to attach run status/logs to
  --create-task                   Auto-create a new Workstream task in the active space
  --task-title <title>            Title for auto-created Workstream task
  --prompt, -p <text>             Explicit prompt text (alternative to positional args)
  --json                          Emit machine-readable JSON output

Audit Options:
  --cwd <dir>                     Repository directory to audit (default: current directory)
  --recent <n>                    Number of recent commits to scan (default: 5)
  --message <text>                Validate a candidate commit message for 3rd-party attribution
  --command <cmd>                 Validate a candidate git commit command
  --json                          Emit machine-readable JSON output

Global Flags:
  -h, --help                      Show help
  -v, --version                   Show version
`;
}
var VALUE_FLAGS = /* @__PURE__ */ new Set([
  "--provider",
  "--cwd",
  "--model",
  "--effort",
  "--mode",
  "--conversation",
  "-c",
  "--add-dir",
  "--timeout",
  "--json-schema",
  "--skill",
  "--space-id",
  "--task-id",
  "--task-title",
  "--prompt",
  "-p",
  "--limit",
  "--recent",
  "--message",
  "--command"
]);
var BOOLEAN_FLAGS = /* @__PURE__ */ new Set(["-h", "--help", "--json", "--create-task", "--no-skills"]);
function parseArgs(args) {
  const flags = /* @__PURE__ */ new Map();
  const booleans = /* @__PURE__ */ new Set();
  const positionals = [];
  const pushFlag = (key, value) => {
    if (key === "--sandbox") {
      if (value !== "true" && value !== "false") throw new Error("Expected --sandbox=true or --sandbox=false.");
    } else if (!VALUE_FLAGS.has(key)) {
      throw new Error(`Unsupported option '${key}'. See fbe --help.`);
    }
    if (!value.trim()) throw new Error(`Flag '${key}' requires a value.`);
    const list = flags.get(key) ?? [];
    if (key !== "--add-dir" && key !== "--skill" && list.length) throw new Error(`Duplicate flag '${key}'.`);
    list.push(value);
    flags.set(key, list);
  };
  let afterDoubleDash = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (afterDoubleDash) {
      positionals.push(arg);
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (arg === "--sandbox") {
      pushFlag(arg, "true");
      continue;
    }
    if (arg.startsWith("--") && arg.includes("=")) {
      const eqIdx = arg.indexOf("=");
      const name = arg.slice(0, eqIdx);
      const val = arg.slice(eqIdx + 1);
      pushFlag(name, val);
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const next = args[i + 1];
      if (next === void 0 || next.startsWith("--")) {
        throw new Error(`Flag '${arg}' requires a value.`);
      }
      pushFlag(arg, next);
      i += 1;
      continue;
    }
    if (arg.startsWith("-")) {
      if (!BOOLEAN_FLAGS.has(arg)) throw new Error(`Unsupported option '${arg}'. See fbe --help.`);
      booleans.add(arg);
      continue;
    }
    positionals.push(arg);
  }
  return { flags, booleans, positionals };
}
function getLastFlag(parsed, ...names) {
  for (const name of names) {
    const vals = parsed.flags.get(name);
    if (vals && vals.length > 0) {
      return vals[vals.length - 1];
    }
  }
  return void 0;
}
function getAllFlags(parsed, ...names) {
  const out = [];
  for (const name of names) {
    const vals = parsed.flags.get(name);
    if (vals) out.push(...vals);
  }
  return out;
}
async function runCli(argv, io = DEFAULT_IO, deps = {}) {
  const registry2 = deps.registry ?? createDefaultRegistry();
  const runStore = deps.runStore ?? new RunStore();
  const spaceOptions = deps.spaceOptions;
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") {
    io.stdout(getHelpText());
    return 0;
  }
  if (argv[0] === "-v" || argv[0] === "--version" || argv[0] === "version") {
    io.stdout(`${CLI_VERSION}
`);
    return 0;
  }
  const command = argv[0];
  let parsed;
  try {
    parsed = parseArgs(argv.slice(1));
  } catch (err) {
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}
`);
    return 2;
  }
  if (parsed.booleans.has("-h") || parsed.booleans.has("--help")) {
    io.stdout(getHelpText());
    return 0;
  }
  const asJson = parsed.booleans.has("--json");
  try {
    if (command === "doctor") {
      const providers = await inspectProviders(registry2, deps.probe, void 0, void 0, deps.signal);
      const gitPath = findBinaryOnPath("git");
      const droidPath = findBinaryOnPath("droid");
      const activeSpaceId = await discoverActiveSpaceId(void 0, spaceOptions);
      const report = {
        version: CLI_VERSION,
        node: process.version,
        binaries: {
          git: gitPath,
          droid: droidPath
        },
        workstream: {
          activeSpaceId,
          attached: Boolean(activeSpaceId)
        },
        runStoreDir: runStore.baseDir,
        providers,
        ...!providers.length ? { message: NONE_AVAILABLE } : {}
      };
      if (asJson) {
        io.stdout(`${JSON.stringify(report, null, 2)}
`);
      } else {
        io.stdout(`factory-external-acp v${CLI_VERSION} (Node ${process.version})
`);
        io.stdout(`  git:        ${gitPath ?? "NOT FOUND"}
`);
        io.stdout(`  droid:      ${droidPath ?? "NOT FOUND"}
`);
        io.stdout(
          `  workstream: ${activeSpaceId ? `attached (${activeSpaceId})` : "not attached (standalone)"}
`
        );
        io.stdout(`  run store:  ${runStore.baseDir}
`);
        io.stdout(providers.length ? "Providers:\n" : `${NONE_AVAILABLE}
`);
        for (const p of providers) {
          const detail = p.available ? `${p.version ?? "available"} (${p.resolvedPath ?? p.binary})` : `${p.status}${p.reason ? ` \u2014 ${p.reason}` : ""}`;
          const installed = p.installation.installed === null ? "unknown" : p.installation.installed ? "yes" : "no";
          const route = p.acpBridge === "local-agent-sdk" ? "ACP via local Agent SDK bridge" : p.acpBridge ? "ACP via local App Server bridge" : "ACP";
          io.stdout(`  - ${p.provider} ${p.agentLabel} (${p.displayName}): installed=${installed} (${p.installation.source}), ${route}=${detail}
`);
          if (p.permissionNotice) io.stdout(`    ${p.permissionNotice}
`);
        }
      }
      return 0;
    }
    if (command === "models") {
      const { adapter, models } = await listProviderModels(
        registry2,
        getLastFlag(parsed, "--provider"),
        deps.probe,
        deps.signal
      );
      if (asJson) {
        io.stdout(
          `${JSON.stringify({ provider: adapter.id, agentLabel: adapter.agentLabel, count: models.length, models }, null, 2)}
`
        );
      } else {
        if (models.length === 0) {
          io.stdout(`No models returned for provider '${adapter.id}'.
`);
        } else {
          for (const m of models) {
            io.stdout(`${m.id}	${m.displayName}
`);
          }
        }
      }
      return 0;
    }
    if (command === "run" || command === "continue") {
      const provider = getLastFlag(parsed, "--provider");
      const cwd = resolve11(getLastFlag(parsed, "--cwd") ?? process.cwd());
      const model = getLastFlag(parsed, "--model");
      const effort = getLastFlag(parsed, "--effort");
      const mode = getLastFlag(parsed, "--mode");
      if (getAllFlags(parsed, "--conversation", "-c").length > 1) {
        throw new Error("Specify exactly one conversation.");
      }
      const conversationId = getLastFlag(parsed, "--conversation", "-c");
      const addDirs = parsed.flags.get("--add-dir");
      const timeoutRaw = getLastFlag(parsed, "--timeout");
      const timeoutSeconds = timeoutRaw !== void 0 ? Number(timeoutRaw) : void 0;
      const jsonSchema = getLastFlag(parsed, "--json-schema");
      const sandbox = parsed.flags.has("--sandbox") ? getLastFlag(parsed, "--sandbox") === "true" : void 0;
      const skillFlags = parsed.flags.get("--skill");
      const noSkills = parsed.booleans.has("--no-skills");
      const spaceId = getLastFlag(parsed, "--space-id");
      const taskId = getLastFlag(parsed, "--task-id");
      const createTask = parsed.booleans.has("--create-task");
      const taskTitle = getLastFlag(parsed, "--task-title");
      const prompt = getLastFlag(parsed, "--prompt", "-p") ?? parsed.positionals.join(" ").trim();
      if (command === "continue" && !conversationId) {
        io.stderr("Error: `fbe continue` requires `--conversation <id>` (or `-c <id>`).\n");
        return 2;
      }
      if (!prompt) {
        io.stderr(`Error: \`fbe ${command}\` requires a prompt.
`);
        return 2;
      }
      if (timeoutSeconds !== void 0 && (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0 || timeoutSeconds > 2147483)) {
        io.stderr(`Error: invalid --timeout value '${timeoutRaw}'.
`);
        return 2;
      }
      if (noSkills && skillFlags?.length) {
        io.stderr("Error: Cannot combine --no-skills with --skill.\n");
        return 2;
      }
      const skills = noSkills ? [] : skillFlags;
      const { target, sync, agentLabel } = await prepareDelegation({
        provider,
        prompt,
        cwd,
        conversationId,
        model,
        effort,
        mode,
        jsonSchema,
        addDirs,
        sandbox,
        workstreamSpaceId: spaceId,
        workstreamTaskId: taskId,
        createWorkstreamTask: createTask,
        workstreamTaskTitle: taskTitle
      }, registry2, runStore, spaceOptions, deps.probe, false, deps.signal);
      const notice = approvalRestrictions(target.provider)?.permissionNotice ?? "Vendor rules may allow edits or commands without prompting. Additional permission requests are denied here. Use Factory for interactive decisions.";
      io.stderr(`${agentLabel} ${notice}
`);
      if (target.provider === "codex") io.stderr(`Warning: ${CODEX_LOG_WARNING}
`);
      const result = await executeHarnessRun(
        {
          ...target,
          prompt,
          model,
          effort,
          mode,
          conversationId,
          addDirs,
          timeoutSeconds,
          sandbox,
          skills,
          signal: deps.signal
        },
        {
          registry: registry2,
          runStore,
          taskSync: sync?.hooks,
          factoryHome: deps.factoryHome
        }
      );
      const syncSummary = sync?.getSummary() ?? null;
      const gitAudit = publicAudit(result.gitAudit);
      if (asJson) {
        const { stderr, ...adapterResult } = result.adapterResult;
        io.stdout(`${JSON.stringify({
          ...result,
          agentLabel,
          gitAudit,
          record: publicRecord(result.record),
          adapterResult: {
            ...adapterResult,
            warnings: runWarnings(target.provider, adapterResult.warnings),
            toolCalls: result.record.toolCalls,
            deniedActions: result.record.deniedActions ?? []
          },
          workstreamSync: syncSummary
        }, null, 2)}
`);
      } else {
        io.stdout(
          `${agentLabel} Run ${result.runId} [${result.status}] (${result.adapterResult.durationSeconds.toFixed(2)}s)
`
        );
        if (result.record.conversationId) {
          io.stdout(`Conversation: ${result.record.conversationId}
`);
        }
        if (result.gitAudit.isGitRepo) {
          const { headChanged, branchBefore, branchAfter, policyViolation } = gitAudit;
          io.stdout(
            `Git audit: HEAD changed=${headChanged ? "yes" : "no"}, branch changed=${branchBefore !== branchAfter ? "yes" : "no"}, policy violation=${policyViolation ? "yes" : "no"}, changed files=${gitAudit.changedFiles.length}, recorded blocked Git attempts=${gitAudit.recordedBlockedGitAttempts}
`
          );
        }
        if (syncSummary?.enabled) {
          io.stdout(
            `Workstream sync: space=${syncSummary.spaceId} task=${syncSummary.taskId}
`
          );
        }
        for (const warning of result.adapterResult.warnings) io.stderr(`Warning: ${warning}
`);
        if (result.record.error) {
          io.stderr(`Error: ${result.record.error}
`);
        }
        if (result.adapterResult.deniedActions.length > 0) {
          io.stderr("Some actions were denied. Review partial work. Do not retry forbidden Git operations.\n");
        }
        if (result.adapterResult.response) {
          io.stdout(`
${result.adapterResult.response}
`);
        }
      }
      return result.status === "success" ? 0 : 1;
    }
    if (command === "status") {
      const runId = parsed.positionals[0];
      if (runId) {
        const record2 = await runStore.getRun(runId);
        if (!record2) {
          io.stderr(`Run '${runId}' not found.
`);
          return 1;
        }
        if (asJson) {
          io.stdout(`${JSON.stringify(publicRecord(record2), null, 2)}
`);
        } else {
          io.stdout(`Run:          ${record2.runId}
`);
          io.stdout(`Provider:     ${record2.provider}
`);
          io.stdout(`Status:       ${record2.status}
`);
          io.stdout(`Model:        ${record2.model ?? "(default)"}
`);
          io.stdout(`Mode:         ${record2.mode ?? "(default)"}
`);
          io.stdout(`Conversation: ${record2.conversationId ?? "(none)"}
`);
          io.stdout(`Workspace:    ${record2.cwd}
`);
          io.stdout(`Started:      ${record2.startedAt}
`);
          if (record2.finishedAt) {
            io.stdout(`Finished:     ${record2.finishedAt}
`);
          }
          io.stdout(`Log:          ${record2.logPath}
`);
          if (record2.provider === "codex") io.stderr(`Warning: ${CODEX_LOG_WARNING}
`);
        }
        return 0;
      }
      const limitRaw = getLastFlag(parsed, "--limit");
      const limit = limitRaw ? Number(limitRaw) : 10;
      const runs = await runStore.listRuns(
        Number.isFinite(limit) && limit > 0 ? limit : 10
      );
      if (asJson) {
        io.stdout(`${JSON.stringify({ count: runs.length, runs: runs.map(publicRecord) }, null, 2)}
`);
      } else if (runs.length === 0) {
        io.stdout("No harness runs recorded yet.\n");
      } else {
        for (const r of runs) {
          io.stdout(
            `${r.runId}	${r.provider}	${r.status}	${r.startedAt}	${r.cwd}
`
          );
        }
        if (runs.some((r) => r.provider === "codex")) io.stderr(`Warning: ${CODEX_LOG_WARNING}
`);
      }
      return 0;
    }
    if (command === "audit") {
      const cwd = resolve11(getLastFlag(parsed, "--cwd") ?? process.cwd());
      const recentRaw = getLastFlag(parsed, "--recent");
      const recent = recentRaw !== void 0 ? Number(recentRaw) : 5;
      const commitMessage = getLastFlag(parsed, "--message");
      const commitCommand = getLastFlag(parsed, "--command");
      const repoAudit = await auditRepoForDroidCommit(
        cwd,
        Number.isFinite(recent) && recent >= 0 ? recent : 5
      );
      const commitMessageAudit = commitMessage !== void 0 ? (() => {
        const findings = findForbiddenAttribution(commitMessage);
        return { clean: findings.length === 0, findings };
      })() : void 0;
      const commitCommandAudit = commitCommand !== void 0 ? validateDroidCommitCommand(commitCommand) : void 0;
      const allChecksPassed = repoAudit.recentCommitFindings.length === 0 && (commitMessageAudit?.clean ?? true) && (commitCommandAudit?.allowed ?? true);
      const payload = {
        cwd,
        allChecksPassed,
        repoAudit,
        ...commitMessageAudit ? { commitMessageAudit } : {},
        ...commitCommandAudit ? { commitCommandAudit } : {}
      };
      if (asJson) {
        io.stdout(`${JSON.stringify(payload, null, 2)}
`);
      } else {
        io.stdout(`${repoAudit.summary}
`);
        if (repoAudit.changedFiles.length > 0) {
          io.stdout(`Changed files (${repoAudit.changedFiles.length}):
`);
          for (const f of repoAudit.changedFiles) {
            io.stdout(`  - ${f}
`);
          }
        }
        if (commitMessageAudit) {
          io.stdout(
            `Commit message attribution check: ${commitMessageAudit.clean ? "PASS" : "FAIL"}
`
          );
          for (const f of commitMessageAudit.findings) {
            io.stderr(`  - ${f.reason}
`);
          }
        }
        if (commitCommandAudit) {
          io.stdout(
            `Commit command validation: ${commitCommandAudit.allowed ? "PASS" : "FAIL"}
`
          );
          for (const v of commitCommandAudit.violations) {
            io.stderr(`  - [${v.code}] ${v.message}
`);
          }
        }
      }
      return allChecksPassed ? 0 : 1;
    }
    io.stderr(`Unknown command '${command}'. Run \`fbe --help\` for usage.
`);
    return 2;
  } catch (err) {
    if (err instanceof UnavailableProvider) {
      io.stderr(`${err.message}
`);
      return 1;
    }
    io.stderr(`Error: ${err instanceof Error ? err.message : String(err)}
`);
    return 1;
  }
}
function isDirectEntry(metaUrl) {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync6(fileURLToPath(metaUrl)) === realpathSync6(argv1);
  } catch {
    return resolve11(fileURLToPath(metaUrl)) === resolve11(argv1);
  }
}
if (isDirectEntry(import.meta.url)) {
  const controller = new AbortController();
  process.once("SIGINT", () => controller.abort());
  process.once("SIGTERM", () => controller.abort());
  runCli(process.argv.slice(2), DEFAULT_IO, { signal: controller.signal }).then((code) => {
    process.exit(code);
  }).catch((err) => {
    process.stderr.write(
      `Fatal error: ${err instanceof Error ? err.message : String(err)}
`
    );
    process.exit(1);
  });
}
export {
  CLI_VERSION,
  runCli
};
