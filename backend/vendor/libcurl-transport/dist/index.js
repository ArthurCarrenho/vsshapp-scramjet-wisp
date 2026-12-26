(function(g,f){if(typeof exports=="object"&&typeof module<"u"){module.exports=f(require)}else if("function"==typeof define && define.amd){define("LibcurlTransport",["fs","path"],function(_d_0,_d_1){var d={"fs": _d_0,"path": _d_1},r=function(m){if(m in d) return d[m];if(typeof require=="function") return require(m);throw new Error("Cannot find module '"+m+"'")};return f(r)})}else {var gN={"fs":"fs","path":"path"},gReq=function(r){var mod = r in gN ? g[gN[r]] : g[r]; return mod };g["LibcurlTransport"]=f(gReq)}}(typeof globalThis < "u" ? globalThis : typeof self < "u" ? self : this,function(require){var exports={};var __exports=exports;var module={exports};
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var src_exports = {};
__export(src_exports, {
  LibcurlClient: () => LibcurlClient,
  LibcurlWorkerClient: () => LibcurlWorkerClient,
  WISP_REASONS: () => WISP_REASONS,
  browserProfile: () => browserProfile,
  default: () => LibcurlClient,
  headerOrder: () => headerOrder
});
module.exports = __toCommonJS(src_exports);

// lib/libcurl.mjs
var libcurl = function() {
  var Module = typeof Module != "undefined" ? Module : {};
  var moduleOverrides = Object.assign({}, Module);
  var arguments_ = [];
  var thisProgram = "./this.program";
  var quit_ = (status, toThrow) => {
    throw toThrow;
  };
  var ENVIRONMENT_IS_WEB = typeof window == "object";
  var ENVIRONMENT_IS_WORKER = typeof importScripts == "function";
  var ENVIRONMENT_IS_NODE = typeof process == "object" && typeof process.versions == "object" && typeof process.versions.node == "string";
  var scriptDirectory = "";
  function locateFile(path) {
    if (Module["locateFile"]) {
      return Module["locateFile"](path, scriptDirectory);
    }
    return scriptDirectory + path;
  }
  var read_, readAsync, readBinary, setWindowTitle;
  if (ENVIRONMENT_IS_WEB || ENVIRONMENT_IS_WORKER) {
    if (ENVIRONMENT_IS_WORKER) {
      scriptDirectory = self.location.href;
    } else if (typeof document != "undefined" && document.currentScript) {
      scriptDirectory = document.currentScript.src;
    }
    if (scriptDirectory.indexOf("blob:") !== 0) {
      scriptDirectory = scriptDirectory.substr(0, scriptDirectory.replace(/[?#].*/, "").lastIndexOf("/") + 1);
    } else {
      scriptDirectory = "";
    }
    {
      read_ = (url) => {
        var xhr = new XMLHttpRequest();
        xhr.open("GET", url, false);
        xhr.send(null);
        return xhr.responseText;
      };
      if (ENVIRONMENT_IS_WORKER) {
        readBinary = (url) => {
          var xhr = new XMLHttpRequest();
          xhr.open("GET", url, false);
          xhr.responseType = "arraybuffer";
          xhr.send(null);
          return new Uint8Array(xhr.response);
        };
      }
      readAsync = (url, onload, onerror) => {
        var xhr = new XMLHttpRequest();
        xhr.open("GET", url, true);
        xhr.responseType = "arraybuffer";
        xhr.onload = () => {
          if (xhr.status == 200 || xhr.status == 0 && xhr.response) {
            onload(xhr.response);
            return;
          }
          onerror();
        };
        xhr.onerror = onerror;
        xhr.send(null);
      };
    }
    setWindowTitle = (title) => document.title = title;
  } else {
  }
  var out = Module["print"] || console.log.bind(console);
  var err = Module["printErr"] || console.warn.bind(console);
  Object.assign(Module, moduleOverrides);
  moduleOverrides = null;
  if (Module["arguments"]) arguments_ = Module["arguments"];
  if (Module["thisProgram"]) thisProgram = Module["thisProgram"];
  if (Module["quit"]) quit_ = Module["quit"];
  function convertJsFunctionToWasm(func, sig) {
    if (typeof WebAssembly.Function == "function") {
      var typeNames = { "i": "i32", "j": "i64", "f": "f32", "d": "f64" };
      var type = { parameters: [], results: sig[0] == "v" ? [] : [typeNames[sig[0]]] };
      for (var i = 1; i < sig.length; ++i) {
        type.parameters.push(typeNames[sig[i]]);
      }
      return new WebAssembly.Function(type, func);
    }
    var typeSection = [1, 0, 1, 96];
    var sigRet = sig.slice(0, 1);
    var sigParam = sig.slice(1);
    var typeCodes = { "i": 127, "j": 126, "f": 125, "d": 124 };
    typeSection.push(sigParam.length);
    for (var i = 0; i < sigParam.length; ++i) {
      typeSection.push(typeCodes[sigParam[i]]);
    }
    if (sigRet == "v") {
      typeSection.push(0);
    } else {
      typeSection = typeSection.concat([1, typeCodes[sigRet]]);
    }
    typeSection[1] = typeSection.length - 2;
    var bytes = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0].concat(typeSection, [2, 7, 1, 1, 101, 1, 102, 0, 0, 7, 5, 1, 1, 102, 0, 0]));
    var module2 = new WebAssembly.Module(bytes);
    var instance = new WebAssembly.Instance(module2, { "e": { "f": func } });
    var wrappedFunc = instance.exports["f"];
    return wrappedFunc;
  }
  var freeTableIndexes = [];
  var functionsInTableMap;
  function getEmptyTableSlot() {
    if (freeTableIndexes.length) {
      return freeTableIndexes.pop();
    }
    try {
      wasmTable.grow(1);
    } catch (err2) {
      if (!(err2 instanceof RangeError)) {
        throw err2;
      }
      throw "Unable to grow wasm table. Set ALLOW_TABLE_GROWTH.";
    }
    return wasmTable.length - 1;
  }
  function updateTableMap(offset, count) {
    for (var i = offset; i < offset + count; i++) {
      var item = getWasmTableEntry(i);
      if (item) {
        functionsInTableMap.set(item, i);
      }
    }
  }
  function addFunction(func, sig) {
    if (!functionsInTableMap) {
      functionsInTableMap = /* @__PURE__ */ new WeakMap();
      updateTableMap(0, wasmTable.length);
    }
    if (functionsInTableMap.has(func)) {
      return functionsInTableMap.get(func);
    }
    var ret = getEmptyTableSlot();
    try {
      setWasmTableEntry(ret, func);
    } catch (err2) {
      if (!(err2 instanceof TypeError)) {
        throw err2;
      }
      var wrapped = convertJsFunctionToWasm(func, sig);
      setWasmTableEntry(ret, wrapped);
    }
    functionsInTableMap.set(func, ret);
    return ret;
  }
  function removeFunction(index) {
    functionsInTableMap.delete(getWasmTableEntry(index));
    freeTableIndexes.push(index);
  }
  var tempRet0 = 0;
  var setTempRet0 = (value) => {
    tempRet0 = value;
  };
  var getTempRet0 = () => tempRet0;
  var wasmBinary;
  if (Module["wasmBinary"]) wasmBinary = Module["wasmBinary"];
  var noExitRuntime = Module["noExitRuntime"] || true;
  if (typeof WebAssembly != "object") {
    abort("no native wasm support detected");
  }
  var wasmMemory;
  var ABORT = false;
  var EXITSTATUS;
  function assert(condition, text) {
    if (!condition) {
      abort(text);
    }
  }
  var ALLOC_NORMAL = 0;
  var ALLOC_STACK = 1;
  function allocate(slab, allocator) {
    var ret;
    if (allocator == ALLOC_STACK) {
      ret = stackAlloc(slab.length);
    } else {
      ret = _malloc(slab.length);
    }
    if (!slab.subarray && !slab.slice) {
      slab = new Uint8Array(slab);
    }
    HEAPU8.set(slab, ret);
    return ret;
  }
  var UTF8Decoder = typeof TextDecoder != "undefined" ? new TextDecoder("utf8") : void 0;
  function UTF8ArrayToString(heap, idx, maxBytesToRead) {
    var endIdx = idx + maxBytesToRead;
    var endPtr = idx;
    while (heap[endPtr] && !(endPtr >= endIdx)) ++endPtr;
    if (endPtr - idx > 16 && heap.subarray && UTF8Decoder) {
      return UTF8Decoder.decode(heap.subarray(idx, endPtr));
    } else {
      var str = "";
      while (idx < endPtr) {
        var u0 = heap[idx++];
        if (!(u0 & 128)) {
          str += String.fromCharCode(u0);
          continue;
        }
        var u1 = heap[idx++] & 63;
        if ((u0 & 224) == 192) {
          str += String.fromCharCode((u0 & 31) << 6 | u1);
          continue;
        }
        var u2 = heap[idx++] & 63;
        if ((u0 & 240) == 224) {
          u0 = (u0 & 15) << 12 | u1 << 6 | u2;
        } else {
          u0 = (u0 & 7) << 18 | u1 << 12 | u2 << 6 | heap[idx++] & 63;
        }
        if (u0 < 65536) {
          str += String.fromCharCode(u0);
        } else {
          var ch = u0 - 65536;
          str += String.fromCharCode(55296 | ch >> 10, 56320 | ch & 1023);
        }
      }
    }
    return str;
  }
  function UTF8ToString(ptr, maxBytesToRead) {
    return ptr ? UTF8ArrayToString(HEAPU8, ptr, maxBytesToRead) : "";
  }
  function stringToUTF8Array(str, heap, outIdx, maxBytesToWrite) {
    if (!(maxBytesToWrite > 0)) return 0;
    var startIdx = outIdx;
    var endIdx = outIdx + maxBytesToWrite - 1;
    for (var i = 0; i < str.length; ++i) {
      var u = str.charCodeAt(i);
      if (u >= 55296 && u <= 57343) {
        var u1 = str.charCodeAt(++i);
        u = 65536 + ((u & 1023) << 10) | u1 & 1023;
      }
      if (u <= 127) {
        if (outIdx >= endIdx) break;
        heap[outIdx++] = u;
      } else if (u <= 2047) {
        if (outIdx + 1 >= endIdx) break;
        heap[outIdx++] = 192 | u >> 6;
        heap[outIdx++] = 128 | u & 63;
      } else if (u <= 65535) {
        if (outIdx + 2 >= endIdx) break;
        heap[outIdx++] = 224 | u >> 12;
        heap[outIdx++] = 128 | u >> 6 & 63;
        heap[outIdx++] = 128 | u & 63;
      } else {
        if (outIdx + 3 >= endIdx) break;
        heap[outIdx++] = 240 | u >> 18;
        heap[outIdx++] = 128 | u >> 12 & 63;
        heap[outIdx++] = 128 | u >> 6 & 63;
        heap[outIdx++] = 128 | u & 63;
      }
    }
    heap[outIdx] = 0;
    return outIdx - startIdx;
  }
  function stringToUTF8(str, outPtr, maxBytesToWrite) {
    return stringToUTF8Array(str, HEAPU8, outPtr, maxBytesToWrite);
  }
  function lengthBytesUTF8(str) {
    var len = 0;
    for (var i = 0; i < str.length; ++i) {
      var u = str.charCodeAt(i);
      if (u >= 55296 && u <= 57343) u = 65536 + ((u & 1023) << 10) | str.charCodeAt(++i) & 1023;
      if (u <= 127) ++len;
      else if (u <= 2047) len += 2;
      else if (u <= 65535) len += 3;
      else len += 4;
    }
    return len;
  }
  function allocateUTF8(str) {
    var size = lengthBytesUTF8(str) + 1;
    var ret = _malloc(size);
    if (ret) stringToUTF8Array(str, HEAP8, ret, size);
    return ret;
  }
  function writeArrayToMemory(array, buffer2) {
    HEAP8.set(array, buffer2);
  }
  function writeAsciiToMemory(str, buffer2, dontAddNull) {
    for (var i = 0; i < str.length; ++i) {
      HEAP8[buffer2++ >> 0] = str.charCodeAt(i);
    }
    if (!dontAddNull) HEAP8[buffer2 >> 0] = 0;
  }
  var buffer, HEAP8, HEAPU8, HEAP16, HEAPU16, HEAP32, HEAPU32, HEAPF32, HEAPF64;
  function updateGlobalBufferAndViews(buf) {
    buffer = buf;
    Module["HEAP8"] = HEAP8 = new Int8Array(buf);
    Module["HEAP16"] = HEAP16 = new Int16Array(buf);
    Module["HEAP32"] = HEAP32 = new Int32Array(buf);
    Module["HEAPU8"] = HEAPU8 = new Uint8Array(buf);
    Module["HEAPU16"] = HEAPU16 = new Uint16Array(buf);
    Module["HEAPU32"] = HEAPU32 = new Uint32Array(buf);
    Module["HEAPF32"] = HEAPF32 = new Float32Array(buf);
    Module["HEAPF64"] = HEAPF64 = new Float64Array(buf);
  }
  var INITIAL_MEMORY = Module["INITIAL_MEMORY"] || 16777216;
  var wasmTable;
  var __ATPRERUN__ = [];
  var __ATINIT__ = [];
  var __ATPOSTRUN__ = [];
  var runtimeInitialized = false;
  var runtimeExited = false;
  function preRun() {
    if (Module["preRun"]) {
      if (typeof Module["preRun"] == "function") Module["preRun"] = [Module["preRun"]];
      while (Module["preRun"].length) {
        addOnPreRun(Module["preRun"].shift());
      }
    }
    callRuntimeCallbacks(__ATPRERUN__);
  }
  function initRuntime() {
    runtimeInitialized = true;
    if (!Module["noFSInit"] && !FS.init.initialized) FS.init();
    FS.ignorePermissions = false;
    TTY.init();
    SOCKFS.root = FS.mount(SOCKFS, {}, null);
    PIPEFS.root = FS.mount(PIPEFS, {}, null);
    callRuntimeCallbacks(__ATINIT__);
  }
  function postRun() {
    if (Module["postRun"]) {
      if (typeof Module["postRun"] == "function") Module["postRun"] = [Module["postRun"]];
      while (Module["postRun"].length) {
        addOnPostRun(Module["postRun"].shift());
      }
    }
    callRuntimeCallbacks(__ATPOSTRUN__);
  }
  function addOnPreRun(cb) {
    __ATPRERUN__.unshift(cb);
  }
  function addOnInit(cb) {
    __ATINIT__.unshift(cb);
  }
  function addOnPostRun(cb) {
    __ATPOSTRUN__.unshift(cb);
  }
  var runDependencies = 0;
  var runDependencyWatcher = null;
  var dependenciesFulfilled = null;
  function getUniqueRunDependency(id) {
    return id;
  }
  function addRunDependency(id) {
    runDependencies++;
    if (Module["monitorRunDependencies"]) {
      Module["monitorRunDependencies"](runDependencies);
    }
  }
  function removeRunDependency(id) {
    runDependencies--;
    if (Module["monitorRunDependencies"]) {
      Module["monitorRunDependencies"](runDependencies);
    }
    if (runDependencies == 0) {
      if (runDependencyWatcher !== null) {
        clearInterval(runDependencyWatcher);
        runDependencyWatcher = null;
      }
      if (dependenciesFulfilled) {
        var callback = dependenciesFulfilled;
        dependenciesFulfilled = null;
        callback();
      }
    }
  }
  Module["preloadedImages"] = {};
  Module["preloadedAudios"] = {};
  function abort(what) {
    {
      if (Module["onAbort"]) {
        Module["onAbort"](what);
      }
    }
    what = "Aborted(" + what + ")";
    err(what);
    ABORT = true;
    EXITSTATUS = 1;
    what += ". Build with -s ASSERTIONS=1 for more info.";
    var e = new WebAssembly.RuntimeError(what);
    throw e;
  }
  var dataURIPrefix = "data:application/octet-stream;base64,";
  function isDataURI(filename) {
    return filename.startsWith(dataURIPrefix);
  }
  var wasmBinaryFile;
  wasmBinaryFile = "emscripten_compiled.wasm";
  if (!isDataURI(wasmBinaryFile)) {
    wasmBinaryFile = locateFile(wasmBinaryFile);
  }
  function getBinary(file) {
    try {
      if (file == wasmBinaryFile && wasmBinary) {
        return new Uint8Array(wasmBinary);
      }
      if (readBinary) {
        return readBinary(file);
      } else {
        throw "both async and sync fetching of the wasm failed";
      }
    } catch (err2) {
      abort(err2);
    }
  }
  function getBinaryPromise() {
    if (!wasmBinary && (ENVIRONMENT_IS_WEB || ENVIRONMENT_IS_WORKER)) {
      if (typeof fetch == "function") {
        return fetch(wasmBinaryFile, { credentials: "same-origin" }).then(function(response) {
          if (!response["ok"]) {
            throw "failed to load wasm binary file at '" + wasmBinaryFile + "'";
          }
          return response["arrayBuffer"]();
        }).catch(function() {
          return getBinary(wasmBinaryFile);
        });
      }
    }
    return Promise.resolve().then(function() {
      return getBinary(wasmBinaryFile);
    });
  }
  function createWasm() {
    var info = { "a": asmLibraryArg };
    function receiveInstance(instance, module2) {
      var exports2 = instance.exports;
      Module["asm"] = exports2;
      wasmMemory = Module["asm"]["_"];
      updateGlobalBufferAndViews(wasmMemory.buffer);
      wasmTable = Module["asm"]["Ka"];
      addOnInit(Module["asm"]["$"]);
      removeRunDependency("wasm-instantiate");
    }
    addRunDependency("wasm-instantiate");
    function receiveInstantiationResult(result) {
      receiveInstance(result["instance"]);
    }
    function instantiateArrayBuffer(receiver) {
      return getBinaryPromise().then(function(binary) {
        return WebAssembly.instantiate(binary, info);
      }).then(function(instance) {
        return instance;
      }).then(receiver, function(reason) {
        err("failed to asynchronously prepare wasm: " + reason);
        abort(reason);
      });
    }
    function instantiateAsync() {
      if (!wasmBinary && typeof WebAssembly.instantiateStreaming == "function" && !isDataURI(wasmBinaryFile) && typeof fetch == "function") {
        return fetch(wasmBinaryFile, { credentials: "same-origin" }).then(function(response) {
          var result = WebAssembly.instantiateStreaming(response, info);
          return result.then(receiveInstantiationResult, function(reason) {
            err("wasm streaming compile failed: " + reason);
            err("falling back to ArrayBuffer instantiation");
            return instantiateArrayBuffer(receiveInstantiationResult);
          });
        });
      } else {
        return instantiateArrayBuffer(receiveInstantiationResult);
      }
    }
    if (Module["instantiateWasm"]) {
      try {
        var exports = Module["instantiateWasm"](info, receiveInstance);
        return exports;
      } catch (e) {
        err("Module.instantiateWasm callback failed with error: " + e);
        return false;
      }
    }
    instantiateAsync();
    return {};
  }
  var tempDouble;
  var tempI64;
  function callRuntimeCallbacks(callbacks) {
    while (callbacks.length > 0) {
      var callback = callbacks.shift();
      if (typeof callback == "function") {
        callback(Module);
        continue;
      }
      var func = callback.func;
      if (typeof func == "number") {
        if (callback.arg === void 0) {
          getWasmTableEntry(func)();
        } else {
          getWasmTableEntry(func)(callback.arg);
        }
      } else {
        func(callback.arg === void 0 ? null : callback.arg);
      }
    }
  }
  function getWasmTableEntry(funcPtr) {
    return wasmTable.get(funcPtr);
  }
  function handleException(e) {
    if (e instanceof ExitStatus || e == "unwind") {
      return EXITSTATUS;
    }
    quit_(1, e);
  }
  function setWasmTableEntry(idx, func) {
    wasmTable.set(idx, func);
  }
  function ___assert_fail(condition, filename, line, func) {
    abort("Assertion failed: " + UTF8ToString(condition) + ", at: " + [filename ? UTF8ToString(filename) : "unknown filename", line, func ? UTF8ToString(func) : "unknown function"]);
  }
  function ___call_sighandler(fp, sig) {
    getWasmTableEntry(fp)(sig);
  }
  function ___cxa_allocate_exception(size) {
    return _malloc(size + 16) + 16;
  }
  function ExceptionInfo(excPtr) {
    this.excPtr = excPtr;
    this.ptr = excPtr - 16;
    this.set_type = function(type) {
      HEAP32[this.ptr + 4 >> 2] = type;
    };
    this.get_type = function() {
      return HEAP32[this.ptr + 4 >> 2];
    };
    this.set_destructor = function(destructor) {
      HEAP32[this.ptr + 8 >> 2] = destructor;
    };
    this.get_destructor = function() {
      return HEAP32[this.ptr + 8 >> 2];
    };
    this.set_refcount = function(refcount) {
      HEAP32[this.ptr >> 2] = refcount;
    };
    this.set_caught = function(caught) {
      caught = caught ? 1 : 0;
      HEAP8[this.ptr + 12 >> 0] = caught;
    };
    this.get_caught = function() {
      return HEAP8[this.ptr + 12 >> 0] != 0;
    };
    this.set_rethrown = function(rethrown) {
      rethrown = rethrown ? 1 : 0;
      HEAP8[this.ptr + 13 >> 0] = rethrown;
    };
    this.get_rethrown = function() {
      return HEAP8[this.ptr + 13 >> 0] != 0;
    };
    this.init = function(type, destructor) {
      this.set_type(type);
      this.set_destructor(destructor);
      this.set_refcount(0);
      this.set_caught(false);
      this.set_rethrown(false);
    };
    this.add_ref = function() {
      var value = HEAP32[this.ptr >> 2];
      HEAP32[this.ptr >> 2] = value + 1;
    };
    this.release_ref = function() {
      var prev = HEAP32[this.ptr >> 2];
      HEAP32[this.ptr >> 2] = prev - 1;
      return prev === 1;
    };
  }
  var exceptionLast = 0;
  var uncaughtExceptionCount = 0;
  function ___cxa_throw(ptr, type, destructor) {
    var info = new ExceptionInfo(ptr);
    info.init(type, destructor);
    exceptionLast = ptr;
    uncaughtExceptionCount++;
    throw ptr;
  }
  var PATH = { splitPath: function(filename) {
    var splitPathRe = /^(\/?|)([\s\S]*?)((?:\.{1,2}|[^\/]+?|)(\.[^.\/]*|))(?:[\/]*)$/;
    return splitPathRe.exec(filename).slice(1);
  }, normalizeArray: function(parts, allowAboveRoot) {
    var up = 0;
    for (var i = parts.length - 1; i >= 0; i--) {
      var last = parts[i];
      if (last === ".") {
        parts.splice(i, 1);
      } else if (last === "..") {
        parts.splice(i, 1);
        up++;
      } else if (up) {
        parts.splice(i, 1);
        up--;
      }
    }
    if (allowAboveRoot) {
      for (; up; up--) {
        parts.unshift("..");
      }
    }
    return parts;
  }, normalize: function(path) {
    var isAbsolute = path.charAt(0) === "/", trailingSlash = path.substr(-1) === "/";
    path = PATH.normalizeArray(path.split("/").filter(function(p) {
      return !!p;
    }), !isAbsolute).join("/");
    if (!path && !isAbsolute) {
      path = ".";
    }
    if (path && trailingSlash) {
      path += "/";
    }
    return (isAbsolute ? "/" : "") + path;
  }, dirname: function(path) {
    var result = PATH.splitPath(path), root = result[0], dir = result[1];
    if (!root && !dir) {
      return ".";
    }
    if (dir) {
      dir = dir.substr(0, dir.length - 1);
    }
    return root + dir;
  }, basename: function(path) {
    if (path === "/") return "/";
    path = PATH.normalize(path);
    path = path.replace(/\/$/, "");
    var lastSlash = path.lastIndexOf("/");
    if (lastSlash === -1) return path;
    return path.substr(lastSlash + 1);
  }, extname: function(path) {
    return PATH.splitPath(path)[3];
  }, join: function() {
    var paths = Array.prototype.slice.call(arguments, 0);
    return PATH.normalize(paths.join("/"));
  }, join2: function(l, r) {
    return PATH.normalize(l + "/" + r);
  } };
  function getRandomDevice() {
    if (typeof crypto == "object" && typeof crypto["getRandomValues"] == "function") {
      var randomBuffer = new Uint8Array(1);
      return function() {
        crypto.getRandomValues(randomBuffer);
        return randomBuffer[0];
      };
    } else return function() {
      abort("randomDevice");
    };
  }
  var PATH_FS = { resolve: function() {
    var resolvedPath = "", resolvedAbsolute = false;
    for (var i = arguments.length - 1; i >= -1 && !resolvedAbsolute; i--) {
      var path = i >= 0 ? arguments[i] : FS.cwd();
      if (typeof path != "string") {
        throw new TypeError("Arguments to path.resolve must be strings");
      } else if (!path) {
        return "";
      }
      resolvedPath = path + "/" + resolvedPath;
      resolvedAbsolute = path.charAt(0) === "/";
    }
    resolvedPath = PATH.normalizeArray(resolvedPath.split("/").filter(function(p) {
      return !!p;
    }), !resolvedAbsolute).join("/");
    return (resolvedAbsolute ? "/" : "") + resolvedPath || ".";
  }, relative: function(from, to) {
    from = PATH_FS.resolve(from).substr(1);
    to = PATH_FS.resolve(to).substr(1);
    function trim(arr) {
      var start = 0;
      for (; start < arr.length; start++) {
        if (arr[start] !== "") break;
      }
      var end = arr.length - 1;
      for (; end >= 0; end--) {
        if (arr[end] !== "") break;
      }
      if (start > end) return [];
      return arr.slice(start, end - start + 1);
    }
    var fromParts = trim(from.split("/"));
    var toParts = trim(to.split("/"));
    var length = Math.min(fromParts.length, toParts.length);
    var samePartsLength = length;
    for (var i = 0; i < length; i++) {
      if (fromParts[i] !== toParts[i]) {
        samePartsLength = i;
        break;
      }
    }
    var outputParts = [];
    for (var i = samePartsLength; i < fromParts.length; i++) {
      outputParts.push("..");
    }
    outputParts = outputParts.concat(toParts.slice(samePartsLength));
    return outputParts.join("/");
  } };
  var TTY = { ttys: [], init: function() {
  }, shutdown: function() {
  }, register: function(dev, ops) {
    TTY.ttys[dev] = { input: [], output: [], ops };
    FS.registerDevice(dev, TTY.stream_ops);
  }, stream_ops: { open: function(stream) {
    var tty = TTY.ttys[stream.node.rdev];
    if (!tty) {
      throw new FS.ErrnoError(43);
    }
    stream.tty = tty;
    stream.seekable = false;
  }, close: function(stream) {
    stream.tty.ops.flush(stream.tty);
  }, flush: function(stream) {
    stream.tty.ops.flush(stream.tty);
  }, read: function(stream, buffer2, offset, length, pos) {
    if (!stream.tty || !stream.tty.ops.get_char) {
      throw new FS.ErrnoError(60);
    }
    var bytesRead = 0;
    for (var i = 0; i < length; i++) {
      var result;
      try {
        result = stream.tty.ops.get_char(stream.tty);
      } catch (e) {
        throw new FS.ErrnoError(29);
      }
      if (result === void 0 && bytesRead === 0) {
        throw new FS.ErrnoError(6);
      }
      if (result === null || result === void 0) break;
      bytesRead++;
      buffer2[offset + i] = result;
    }
    if (bytesRead) {
      stream.node.timestamp = Date.now();
    }
    return bytesRead;
  }, write: function(stream, buffer2, offset, length, pos) {
    if (!stream.tty || !stream.tty.ops.put_char) {
      throw new FS.ErrnoError(60);
    }
    try {
      for (var i = 0; i < length; i++) {
        stream.tty.ops.put_char(stream.tty, buffer2[offset + i]);
      }
    } catch (e) {
      throw new FS.ErrnoError(29);
    }
    if (length) {
      stream.node.timestamp = Date.now();
    }
    return i;
  } }, default_tty_ops: { get_char: function(tty) {
    if (!tty.input.length) {
      var result = null;
      if (typeof window != "undefined" && typeof window.prompt == "function") {
        result = window.prompt("Input: ");
        if (result !== null) {
          result += "\n";
        }
      } else if (typeof readline == "function") {
        result = readline();
        if (result !== null) {
          result += "\n";
        }
      }
      if (!result) {
        return null;
      }
      tty.input = intArrayFromString(result, true);
    }
    return tty.input.shift();
  }, put_char: function(tty, val) {
    if (val === null || val === 10) {
      out(UTF8ArrayToString(tty.output, 0));
      tty.output = [];
    } else {
      if (val != 0) tty.output.push(val);
    }
  }, flush: function(tty) {
    if (tty.output && tty.output.length > 0) {
      out(UTF8ArrayToString(tty.output, 0));
      tty.output = [];
    }
  } }, default_tty1_ops: { put_char: function(tty, val) {
    if (val === null || val === 10) {
      err(UTF8ArrayToString(tty.output, 0));
      tty.output = [];
    } else {
      if (val != 0) tty.output.push(val);
    }
  }, flush: function(tty) {
    if (tty.output && tty.output.length > 0) {
      err(UTF8ArrayToString(tty.output, 0));
      tty.output = [];
    }
  } } };
  function zeroMemory(address, size) {
    HEAPU8.fill(0, address, address + size);
  }
  function mmapAlloc(size) {
    abort();
  }
  var MEMFS = { ops_table: null, mount: function(mount) {
    return MEMFS.createNode(null, "/", 16384 | 511, 0);
  }, createNode: function(parent, name, mode, dev) {
    if (FS.isBlkdev(mode) || FS.isFIFO(mode)) {
      throw new FS.ErrnoError(63);
    }
    if (!MEMFS.ops_table) {
      MEMFS.ops_table = { dir: { node: { getattr: MEMFS.node_ops.getattr, setattr: MEMFS.node_ops.setattr, lookup: MEMFS.node_ops.lookup, mknod: MEMFS.node_ops.mknod, rename: MEMFS.node_ops.rename, unlink: MEMFS.node_ops.unlink, rmdir: MEMFS.node_ops.rmdir, readdir: MEMFS.node_ops.readdir, symlink: MEMFS.node_ops.symlink }, stream: { llseek: MEMFS.stream_ops.llseek } }, file: { node: { getattr: MEMFS.node_ops.getattr, setattr: MEMFS.node_ops.setattr }, stream: { llseek: MEMFS.stream_ops.llseek, read: MEMFS.stream_ops.read, write: MEMFS.stream_ops.write, allocate: MEMFS.stream_ops.allocate, mmap: MEMFS.stream_ops.mmap, msync: MEMFS.stream_ops.msync } }, link: { node: { getattr: MEMFS.node_ops.getattr, setattr: MEMFS.node_ops.setattr, readlink: MEMFS.node_ops.readlink }, stream: {} }, chrdev: { node: { getattr: MEMFS.node_ops.getattr, setattr: MEMFS.node_ops.setattr }, stream: FS.chrdev_stream_ops } };
    }
    var node = FS.createNode(parent, name, mode, dev);
    if (FS.isDir(node.mode)) {
      node.node_ops = MEMFS.ops_table.dir.node;
      node.stream_ops = MEMFS.ops_table.dir.stream;
      node.contents = {};
    } else if (FS.isFile(node.mode)) {
      node.node_ops = MEMFS.ops_table.file.node;
      node.stream_ops = MEMFS.ops_table.file.stream;
      node.usedBytes = 0;
      node.contents = null;
    } else if (FS.isLink(node.mode)) {
      node.node_ops = MEMFS.ops_table.link.node;
      node.stream_ops = MEMFS.ops_table.link.stream;
    } else if (FS.isChrdev(node.mode)) {
      node.node_ops = MEMFS.ops_table.chrdev.node;
      node.stream_ops = MEMFS.ops_table.chrdev.stream;
    }
    node.timestamp = Date.now();
    if (parent) {
      parent.contents[name] = node;
      parent.timestamp = node.timestamp;
    }
    return node;
  }, getFileDataAsTypedArray: function(node) {
    if (!node.contents) return new Uint8Array(0);
    if (node.contents.subarray) return node.contents.subarray(0, node.usedBytes);
    return new Uint8Array(node.contents);
  }, expandFileStorage: function(node, newCapacity) {
    var prevCapacity = node.contents ? node.contents.length : 0;
    if (prevCapacity >= newCapacity) return;
    var CAPACITY_DOUBLING_MAX = 1024 * 1024;
    newCapacity = Math.max(newCapacity, prevCapacity * (prevCapacity < CAPACITY_DOUBLING_MAX ? 2 : 1.125) >>> 0);
    if (prevCapacity != 0) newCapacity = Math.max(newCapacity, 256);
    var oldContents = node.contents;
    node.contents = new Uint8Array(newCapacity);
    if (node.usedBytes > 0) node.contents.set(oldContents.subarray(0, node.usedBytes), 0);
  }, resizeFileStorage: function(node, newSize) {
    if (node.usedBytes == newSize) return;
    if (newSize == 0) {
      node.contents = null;
      node.usedBytes = 0;
    } else {
      var oldContents = node.contents;
      node.contents = new Uint8Array(newSize);
      if (oldContents) {
        node.contents.set(oldContents.subarray(0, Math.min(newSize, node.usedBytes)));
      }
      node.usedBytes = newSize;
    }
  }, node_ops: { getattr: function(node) {
    var attr = {};
    attr.dev = FS.isChrdev(node.mode) ? node.id : 1;
    attr.ino = node.id;
    attr.mode = node.mode;
    attr.nlink = 1;
    attr.uid = 0;
    attr.gid = 0;
    attr.rdev = node.rdev;
    if (FS.isDir(node.mode)) {
      attr.size = 4096;
    } else if (FS.isFile(node.mode)) {
      attr.size = node.usedBytes;
    } else if (FS.isLink(node.mode)) {
      attr.size = node.link.length;
    } else {
      attr.size = 0;
    }
    attr.atime = new Date(node.timestamp);
    attr.mtime = new Date(node.timestamp);
    attr.ctime = new Date(node.timestamp);
    attr.blksize = 4096;
    attr.blocks = Math.ceil(attr.size / attr.blksize);
    return attr;
  }, setattr: function(node, attr) {
    if (attr.mode !== void 0) {
      node.mode = attr.mode;
    }
    if (attr.timestamp !== void 0) {
      node.timestamp = attr.timestamp;
    }
    if (attr.size !== void 0) {
      MEMFS.resizeFileStorage(node, attr.size);
    }
  }, lookup: function(parent, name) {
    throw FS.genericErrors[44];
  }, mknod: function(parent, name, mode, dev) {
    return MEMFS.createNode(parent, name, mode, dev);
  }, rename: function(old_node, new_dir, new_name) {
    if (FS.isDir(old_node.mode)) {
      var new_node;
      try {
        new_node = FS.lookupNode(new_dir, new_name);
      } catch (e) {
      }
      if (new_node) {
        for (var i in new_node.contents) {
          throw new FS.ErrnoError(55);
        }
      }
    }
    delete old_node.parent.contents[old_node.name];
    old_node.parent.timestamp = Date.now();
    old_node.name = new_name;
    new_dir.contents[new_name] = old_node;
    new_dir.timestamp = old_node.parent.timestamp;
    old_node.parent = new_dir;
  }, unlink: function(parent, name) {
    delete parent.contents[name];
    parent.timestamp = Date.now();
  }, rmdir: function(parent, name) {
    var node = FS.lookupNode(parent, name);
    for (var i in node.contents) {
      throw new FS.ErrnoError(55);
    }
    delete parent.contents[name];
    parent.timestamp = Date.now();
  }, readdir: function(node) {
    var entries = [".", ".."];
    for (var key in node.contents) {
      if (!node.contents.hasOwnProperty(key)) {
        continue;
      }
      entries.push(key);
    }
    return entries;
  }, symlink: function(parent, newname, oldpath) {
    var node = MEMFS.createNode(parent, newname, 511 | 40960, 0);
    node.link = oldpath;
    return node;
  }, readlink: function(node) {
    if (!FS.isLink(node.mode)) {
      throw new FS.ErrnoError(28);
    }
    return node.link;
  } }, stream_ops: { read: function(stream, buffer2, offset, length, position) {
    var contents = stream.node.contents;
    if (position >= stream.node.usedBytes) return 0;
    var size = Math.min(stream.node.usedBytes - position, length);
    if (size > 8 && contents.subarray) {
      buffer2.set(contents.subarray(position, position + size), offset);
    } else {
      for (var i = 0; i < size; i++) buffer2[offset + i] = contents[position + i];
    }
    return size;
  }, write: function(stream, buffer2, offset, length, position, canOwn) {
    if (buffer2.buffer === HEAP8.buffer) {
      canOwn = false;
    }
    if (!length) return 0;
    var node = stream.node;
    node.timestamp = Date.now();
    if (buffer2.subarray && (!node.contents || node.contents.subarray)) {
      if (canOwn) {
        node.contents = buffer2.subarray(offset, offset + length);
        node.usedBytes = length;
        return length;
      } else if (node.usedBytes === 0 && position === 0) {
        node.contents = buffer2.slice(offset, offset + length);
        node.usedBytes = length;
        return length;
      } else if (position + length <= node.usedBytes) {
        node.contents.set(buffer2.subarray(offset, offset + length), position);
        return length;
      }
    }
    MEMFS.expandFileStorage(node, position + length);
    if (node.contents.subarray && buffer2.subarray) {
      node.contents.set(buffer2.subarray(offset, offset + length), position);
    } else {
      for (var i = 0; i < length; i++) {
        node.contents[position + i] = buffer2[offset + i];
      }
    }
    node.usedBytes = Math.max(node.usedBytes, position + length);
    return length;
  }, llseek: function(stream, offset, whence) {
    var position = offset;
    if (whence === 1) {
      position += stream.position;
    } else if (whence === 2) {
      if (FS.isFile(stream.node.mode)) {
        position += stream.node.usedBytes;
      }
    }
    if (position < 0) {
      throw new FS.ErrnoError(28);
    }
    return position;
  }, allocate: function(stream, offset, length) {
    MEMFS.expandFileStorage(stream.node, offset + length);
    stream.node.usedBytes = Math.max(stream.node.usedBytes, offset + length);
  }, mmap: function(stream, address, length, position, prot, flags) {
    if (address !== 0) {
      throw new FS.ErrnoError(28);
    }
    if (!FS.isFile(stream.node.mode)) {
      throw new FS.ErrnoError(43);
    }
    var ptr;
    var allocated;
    var contents = stream.node.contents;
    if (!(flags & 2) && contents.buffer === buffer) {
      allocated = false;
      ptr = contents.byteOffset;
    } else {
      if (position > 0 || position + length < contents.length) {
        if (contents.subarray) {
          contents = contents.subarray(position, position + length);
        } else {
          contents = Array.prototype.slice.call(contents, position, position + length);
        }
      }
      allocated = true;
      ptr = mmapAlloc(length);
      if (!ptr) {
        throw new FS.ErrnoError(48);
      }
      HEAP8.set(contents, ptr);
    }
    return { ptr, allocated };
  }, msync: function(stream, buffer2, offset, length, mmapFlags) {
    if (!FS.isFile(stream.node.mode)) {
      throw new FS.ErrnoError(43);
    }
    if (mmapFlags & 2) {
      return 0;
    }
    var bytesWritten = MEMFS.stream_ops.write(stream, buffer2, 0, length, offset, false);
    return 0;
  } } };
  function asyncLoad(url, onload, onerror, noRunDep) {
    var dep = !noRunDep ? getUniqueRunDependency("al " + url) : "";
    readAsync(url, function(arrayBuffer) {
      assert(arrayBuffer, 'Loading data file "' + url + '" failed (no arrayBuffer).');
      onload(new Uint8Array(arrayBuffer));
      if (dep) removeRunDependency(dep);
    }, function(event) {
      if (onerror) {
        onerror();
      } else {
        throw 'Loading data file "' + url + '" failed.';
      }
    });
    if (dep) addRunDependency(dep);
  }
  var FS = { root: null, mounts: [], devices: {}, streams: [], nextInode: 1, nameTable: null, currentPath: "/", initialized: false, ignorePermissions: true, ErrnoError: null, genericErrors: {}, filesystems: null, syncFSRequests: 0, lookupPath: (path, opts = {}) => {
    path = PATH_FS.resolve(FS.cwd(), path);
    if (!path) return { path: "", node: null };
    var defaults = { follow_mount: true, recurse_count: 0 };
    for (var key in defaults) {
      if (opts[key] === void 0) {
        opts[key] = defaults[key];
      }
    }
    if (opts.recurse_count > 8) {
      throw new FS.ErrnoError(32);
    }
    var parts = PATH.normalizeArray(path.split("/").filter((p) => !!p), false);
    var current = FS.root;
    var current_path = "/";
    for (var i = 0; i < parts.length; i++) {
      var islast = i === parts.length - 1;
      if (islast && opts.parent) {
        break;
      }
      current = FS.lookupNode(current, parts[i]);
      current_path = PATH.join2(current_path, parts[i]);
      if (FS.isMountpoint(current)) {
        if (!islast || islast && opts.follow_mount) {
          current = current.mounted.root;
        }
      }
      if (!islast || opts.follow) {
        var count = 0;
        while (FS.isLink(current.mode)) {
          var link = FS.readlink(current_path);
          current_path = PATH_FS.resolve(PATH.dirname(current_path), link);
          var lookup = FS.lookupPath(current_path, { recurse_count: opts.recurse_count });
          current = lookup.node;
          if (count++ > 40) {
            throw new FS.ErrnoError(32);
          }
        }
      }
    }
    return { path: current_path, node: current };
  }, getPath: (node) => {
    var path;
    while (true) {
      if (FS.isRoot(node)) {
        var mount = node.mount.mountpoint;
        if (!path) return mount;
        return mount[mount.length - 1] !== "/" ? mount + "/" + path : mount + path;
      }
      path = path ? node.name + "/" + path : node.name;
      node = node.parent;
    }
  }, hashName: (parentid, name) => {
    var hash = 0;
    for (var i = 0; i < name.length; i++) {
      hash = (hash << 5) - hash + name.charCodeAt(i) | 0;
    }
    return (parentid + hash >>> 0) % FS.nameTable.length;
  }, hashAddNode: (node) => {
    var hash = FS.hashName(node.parent.id, node.name);
    node.name_next = FS.nameTable[hash];
    FS.nameTable[hash] = node;
  }, hashRemoveNode: (node) => {
    var hash = FS.hashName(node.parent.id, node.name);
    if (FS.nameTable[hash] === node) {
      FS.nameTable[hash] = node.name_next;
    } else {
      var current = FS.nameTable[hash];
      while (current) {
        if (current.name_next === node) {
          current.name_next = node.name_next;
          break;
        }
        current = current.name_next;
      }
    }
  }, lookupNode: (parent, name) => {
    var errCode = FS.mayLookup(parent);
    if (errCode) {
      throw new FS.ErrnoError(errCode, parent);
    }
    var hash = FS.hashName(parent.id, name);
    for (var node = FS.nameTable[hash]; node; node = node.name_next) {
      var nodeName = node.name;
      if (node.parent.id === parent.id && nodeName === name) {
        return node;
      }
    }
    return FS.lookup(parent, name);
  }, createNode: (parent, name, mode, rdev) => {
    var node = new FS.FSNode(parent, name, mode, rdev);
    FS.hashAddNode(node);
    return node;
  }, destroyNode: (node) => {
    FS.hashRemoveNode(node);
  }, isRoot: (node) => {
    return node === node.parent;
  }, isMountpoint: (node) => {
    return !!node.mounted;
  }, isFile: (mode) => {
    return (mode & 61440) === 32768;
  }, isDir: (mode) => {
    return (mode & 61440) === 16384;
  }, isLink: (mode) => {
    return (mode & 61440) === 40960;
  }, isChrdev: (mode) => {
    return (mode & 61440) === 8192;
  }, isBlkdev: (mode) => {
    return (mode & 61440) === 24576;
  }, isFIFO: (mode) => {
    return (mode & 61440) === 4096;
  }, isSocket: (mode) => {
    return (mode & 49152) === 49152;
  }, flagModes: { "r": 0, "r+": 2, "w": 577, "w+": 578, "a": 1089, "a+": 1090 }, modeStringToFlags: (str) => {
    var flags = FS.flagModes[str];
    if (typeof flags == "undefined") {
      throw new Error("Unknown file open mode: " + str);
    }
    return flags;
  }, flagsToPermissionString: (flag) => {
    var perms = ["r", "w", "rw"][flag & 3];
    if (flag & 512) {
      perms += "w";
    }
    return perms;
  }, nodePermissions: (node, perms) => {
    if (FS.ignorePermissions) {
      return 0;
    }
    if (perms.includes("r") && !(node.mode & 292)) {
      return 2;
    } else if (perms.includes("w") && !(node.mode & 146)) {
      return 2;
    } else if (perms.includes("x") && !(node.mode & 73)) {
      return 2;
    }
    return 0;
  }, mayLookup: (dir) => {
    var errCode = FS.nodePermissions(dir, "x");
    if (errCode) return errCode;
    if (!dir.node_ops.lookup) return 2;
    return 0;
  }, mayCreate: (dir, name) => {
    try {
      var node = FS.lookupNode(dir, name);
      return 20;
    } catch (e) {
    }
    return FS.nodePermissions(dir, "wx");
  }, mayDelete: (dir, name, isdir) => {
    var node;
    try {
      node = FS.lookupNode(dir, name);
    } catch (e) {
      return e.errno;
    }
    var errCode = FS.nodePermissions(dir, "wx");
    if (errCode) {
      return errCode;
    }
    if (isdir) {
      if (!FS.isDir(node.mode)) {
        return 54;
      }
      if (FS.isRoot(node) || FS.getPath(node) === FS.cwd()) {
        return 10;
      }
    } else {
      if (FS.isDir(node.mode)) {
        return 31;
      }
    }
    return 0;
  }, mayOpen: (node, flags) => {
    if (!node) {
      return 44;
    }
    if (FS.isLink(node.mode)) {
      return 32;
    } else if (FS.isDir(node.mode)) {
      if (FS.flagsToPermissionString(flags) !== "r" || flags & 512) {
        return 31;
      }
    }
    return FS.nodePermissions(node, FS.flagsToPermissionString(flags));
  }, MAX_OPEN_FDS: 4096, nextfd: (fd_start = 0, fd_end = FS.MAX_OPEN_FDS) => {
    for (var fd = fd_start; fd <= fd_end; fd++) {
      if (!FS.streams[fd]) {
        return fd;
      }
    }
    throw new FS.ErrnoError(33);
  }, getStream: (fd) => FS.streams[fd], createStream: (stream, fd_start, fd_end) => {
    if (!FS.FSStream) {
      FS.FSStream = function() {
      };
      FS.FSStream.prototype = { object: { get: function() {
        return this.node;
      }, set: function(val) {
        this.node = val;
      } }, isRead: { get: function() {
        return (this.flags & 2097155) !== 1;
      } }, isWrite: { get: function() {
        return (this.flags & 2097155) !== 0;
      } }, isAppend: { get: function() {
        return this.flags & 1024;
      } } };
    }
    stream = Object.assign(new FS.FSStream(), stream);
    var fd = FS.nextfd(fd_start, fd_end);
    stream.fd = fd;
    FS.streams[fd] = stream;
    return stream;
  }, closeStream: (fd) => {
    FS.streams[fd] = null;
  }, chrdev_stream_ops: { open: (stream) => {
    var device = FS.getDevice(stream.node.rdev);
    stream.stream_ops = device.stream_ops;
    if (stream.stream_ops.open) {
      stream.stream_ops.open(stream);
    }
  }, llseek: () => {
    throw new FS.ErrnoError(70);
  } }, major: (dev) => dev >> 8, minor: (dev) => dev & 255, makedev: (ma, mi) => ma << 8 | mi, registerDevice: (dev, ops) => {
    FS.devices[dev] = { stream_ops: ops };
  }, getDevice: (dev) => FS.devices[dev], getMounts: (mount) => {
    var mounts = [];
    var check = [mount];
    while (check.length) {
      var m = check.pop();
      mounts.push(m);
      check.push.apply(check, m.mounts);
    }
    return mounts;
  }, syncfs: (populate, callback) => {
    if (typeof populate == "function") {
      callback = populate;
      populate = false;
    }
    FS.syncFSRequests++;
    if (FS.syncFSRequests > 1) {
      err("warning: " + FS.syncFSRequests + " FS.syncfs operations in flight at once, probably just doing extra work");
    }
    var mounts = FS.getMounts(FS.root.mount);
    var completed = 0;
    function doCallback(errCode) {
      FS.syncFSRequests--;
      return callback(errCode);
    }
    function done(errCode) {
      if (errCode) {
        if (!done.errored) {
          done.errored = true;
          return doCallback(errCode);
        }
        return;
      }
      if (++completed >= mounts.length) {
        doCallback(null);
      }
    }
    mounts.forEach((mount) => {
      if (!mount.type.syncfs) {
        return done(null);
      }
      mount.type.syncfs(mount, populate, done);
    });
  }, mount: (type, opts, mountpoint) => {
    var root = mountpoint === "/";
    var pseudo = !mountpoint;
    var node;
    if (root && FS.root) {
      throw new FS.ErrnoError(10);
    } else if (!root && !pseudo) {
      var lookup = FS.lookupPath(mountpoint, { follow_mount: false });
      mountpoint = lookup.path;
      node = lookup.node;
      if (FS.isMountpoint(node)) {
        throw new FS.ErrnoError(10);
      }
      if (!FS.isDir(node.mode)) {
        throw new FS.ErrnoError(54);
      }
    }
    var mount = { type, opts, mountpoint, mounts: [] };
    var mountRoot = type.mount(mount);
    mountRoot.mount = mount;
    mount.root = mountRoot;
    if (root) {
      FS.root = mountRoot;
    } else if (node) {
      node.mounted = mount;
      if (node.mount) {
        node.mount.mounts.push(mount);
      }
    }
    return mountRoot;
  }, unmount: (mountpoint) => {
    var lookup = FS.lookupPath(mountpoint, { follow_mount: false });
    if (!FS.isMountpoint(lookup.node)) {
      throw new FS.ErrnoError(28);
    }
    var node = lookup.node;
    var mount = node.mounted;
    var mounts = FS.getMounts(mount);
    Object.keys(FS.nameTable).forEach((hash) => {
      var current = FS.nameTable[hash];
      while (current) {
        var next = current.name_next;
        if (mounts.includes(current.mount)) {
          FS.destroyNode(current);
        }
        current = next;
      }
    });
    node.mounted = null;
    var idx = node.mount.mounts.indexOf(mount);
    node.mount.mounts.splice(idx, 1);
  }, lookup: (parent, name) => {
    return parent.node_ops.lookup(parent, name);
  }, mknod: (path, mode, dev) => {
    var lookup = FS.lookupPath(path, { parent: true });
    var parent = lookup.node;
    var name = PATH.basename(path);
    if (!name || name === "." || name === "..") {
      throw new FS.ErrnoError(28);
    }
    var errCode = FS.mayCreate(parent, name);
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    if (!parent.node_ops.mknod) {
      throw new FS.ErrnoError(63);
    }
    return parent.node_ops.mknod(parent, name, mode, dev);
  }, create: (path, mode) => {
    mode = mode !== void 0 ? mode : 438;
    mode &= 4095;
    mode |= 32768;
    return FS.mknod(path, mode, 0);
  }, mkdir: (path, mode) => {
    mode = mode !== void 0 ? mode : 511;
    mode &= 511 | 512;
    mode |= 16384;
    return FS.mknod(path, mode, 0);
  }, mkdirTree: (path, mode) => {
    var dirs = path.split("/");
    var d = "";
    for (var i = 0; i < dirs.length; ++i) {
      if (!dirs[i]) continue;
      d += "/" + dirs[i];
      try {
        FS.mkdir(d, mode);
      } catch (e) {
        if (e.errno != 20) throw e;
      }
    }
  }, mkdev: (path, mode, dev) => {
    if (typeof dev == "undefined") {
      dev = mode;
      mode = 438;
    }
    mode |= 8192;
    return FS.mknod(path, mode, dev);
  }, symlink: (oldpath, newpath) => {
    if (!PATH_FS.resolve(oldpath)) {
      throw new FS.ErrnoError(44);
    }
    var lookup = FS.lookupPath(newpath, { parent: true });
    var parent = lookup.node;
    if (!parent) {
      throw new FS.ErrnoError(44);
    }
    var newname = PATH.basename(newpath);
    var errCode = FS.mayCreate(parent, newname);
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    if (!parent.node_ops.symlink) {
      throw new FS.ErrnoError(63);
    }
    return parent.node_ops.symlink(parent, newname, oldpath);
  }, rename: (old_path, new_path) => {
    var old_dirname = PATH.dirname(old_path);
    var new_dirname = PATH.dirname(new_path);
    var old_name = PATH.basename(old_path);
    var new_name = PATH.basename(new_path);
    var lookup, old_dir, new_dir;
    lookup = FS.lookupPath(old_path, { parent: true });
    old_dir = lookup.node;
    lookup = FS.lookupPath(new_path, { parent: true });
    new_dir = lookup.node;
    if (!old_dir || !new_dir) throw new FS.ErrnoError(44);
    if (old_dir.mount !== new_dir.mount) {
      throw new FS.ErrnoError(75);
    }
    var old_node = FS.lookupNode(old_dir, old_name);
    var relative = PATH_FS.relative(old_path, new_dirname);
    if (relative.charAt(0) !== ".") {
      throw new FS.ErrnoError(28);
    }
    relative = PATH_FS.relative(new_path, old_dirname);
    if (relative.charAt(0) !== ".") {
      throw new FS.ErrnoError(55);
    }
    var new_node;
    try {
      new_node = FS.lookupNode(new_dir, new_name);
    } catch (e) {
    }
    if (old_node === new_node) {
      return;
    }
    var isdir = FS.isDir(old_node.mode);
    var errCode = FS.mayDelete(old_dir, old_name, isdir);
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    errCode = new_node ? FS.mayDelete(new_dir, new_name, isdir) : FS.mayCreate(new_dir, new_name);
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    if (!old_dir.node_ops.rename) {
      throw new FS.ErrnoError(63);
    }
    if (FS.isMountpoint(old_node) || new_node && FS.isMountpoint(new_node)) {
      throw new FS.ErrnoError(10);
    }
    if (new_dir !== old_dir) {
      errCode = FS.nodePermissions(old_dir, "w");
      if (errCode) {
        throw new FS.ErrnoError(errCode);
      }
    }
    FS.hashRemoveNode(old_node);
    try {
      old_dir.node_ops.rename(old_node, new_dir, new_name);
    } catch (e) {
      throw e;
    } finally {
      FS.hashAddNode(old_node);
    }
  }, rmdir: (path) => {
    var lookup = FS.lookupPath(path, { parent: true });
    var parent = lookup.node;
    var name = PATH.basename(path);
    var node = FS.lookupNode(parent, name);
    var errCode = FS.mayDelete(parent, name, true);
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    if (!parent.node_ops.rmdir) {
      throw new FS.ErrnoError(63);
    }
    if (FS.isMountpoint(node)) {
      throw new FS.ErrnoError(10);
    }
    parent.node_ops.rmdir(parent, name);
    FS.destroyNode(node);
  }, readdir: (path) => {
    var lookup = FS.lookupPath(path, { follow: true });
    var node = lookup.node;
    if (!node.node_ops.readdir) {
      throw new FS.ErrnoError(54);
    }
    return node.node_ops.readdir(node);
  }, unlink: (path) => {
    var lookup = FS.lookupPath(path, { parent: true });
    var parent = lookup.node;
    if (!parent) {
      throw new FS.ErrnoError(44);
    }
    var name = PATH.basename(path);
    var node = FS.lookupNode(parent, name);
    var errCode = FS.mayDelete(parent, name, false);
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    if (!parent.node_ops.unlink) {
      throw new FS.ErrnoError(63);
    }
    if (FS.isMountpoint(node)) {
      throw new FS.ErrnoError(10);
    }
    parent.node_ops.unlink(parent, name);
    FS.destroyNode(node);
  }, readlink: (path) => {
    var lookup = FS.lookupPath(path);
    var link = lookup.node;
    if (!link) {
      throw new FS.ErrnoError(44);
    }
    if (!link.node_ops.readlink) {
      throw new FS.ErrnoError(28);
    }
    return PATH_FS.resolve(FS.getPath(link.parent), link.node_ops.readlink(link));
  }, stat: (path, dontFollow) => {
    var lookup = FS.lookupPath(path, { follow: !dontFollow });
    var node = lookup.node;
    if (!node) {
      throw new FS.ErrnoError(44);
    }
    if (!node.node_ops.getattr) {
      throw new FS.ErrnoError(63);
    }
    return node.node_ops.getattr(node);
  }, lstat: (path) => {
    return FS.stat(path, true);
  }, chmod: (path, mode, dontFollow) => {
    var node;
    if (typeof path == "string") {
      var lookup = FS.lookupPath(path, { follow: !dontFollow });
      node = lookup.node;
    } else {
      node = path;
    }
    if (!node.node_ops.setattr) {
      throw new FS.ErrnoError(63);
    }
    node.node_ops.setattr(node, { mode: mode & 4095 | node.mode & ~4095, timestamp: Date.now() });
  }, lchmod: (path, mode) => {
    FS.chmod(path, mode, true);
  }, fchmod: (fd, mode) => {
    var stream = FS.getStream(fd);
    if (!stream) {
      throw new FS.ErrnoError(8);
    }
    FS.chmod(stream.node, mode);
  }, chown: (path, uid, gid, dontFollow) => {
    var node;
    if (typeof path == "string") {
      var lookup = FS.lookupPath(path, { follow: !dontFollow });
      node = lookup.node;
    } else {
      node = path;
    }
    if (!node.node_ops.setattr) {
      throw new FS.ErrnoError(63);
    }
    node.node_ops.setattr(node, { timestamp: Date.now() });
  }, lchown: (path, uid, gid) => {
    FS.chown(path, uid, gid, true);
  }, fchown: (fd, uid, gid) => {
    var stream = FS.getStream(fd);
    if (!stream) {
      throw new FS.ErrnoError(8);
    }
    FS.chown(stream.node, uid, gid);
  }, truncate: (path, len) => {
    if (len < 0) {
      throw new FS.ErrnoError(28);
    }
    var node;
    if (typeof path == "string") {
      var lookup = FS.lookupPath(path, { follow: true });
      node = lookup.node;
    } else {
      node = path;
    }
    if (!node.node_ops.setattr) {
      throw new FS.ErrnoError(63);
    }
    if (FS.isDir(node.mode)) {
      throw new FS.ErrnoError(31);
    }
    if (!FS.isFile(node.mode)) {
      throw new FS.ErrnoError(28);
    }
    var errCode = FS.nodePermissions(node, "w");
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    node.node_ops.setattr(node, { size: len, timestamp: Date.now() });
  }, ftruncate: (fd, len) => {
    var stream = FS.getStream(fd);
    if (!stream) {
      throw new FS.ErrnoError(8);
    }
    if ((stream.flags & 2097155) === 0) {
      throw new FS.ErrnoError(28);
    }
    FS.truncate(stream.node, len);
  }, utime: (path, atime, mtime) => {
    var lookup = FS.lookupPath(path, { follow: true });
    var node = lookup.node;
    node.node_ops.setattr(node, { timestamp: Math.max(atime, mtime) });
  }, open: (path, flags, mode, fd_start, fd_end) => {
    if (path === "") {
      throw new FS.ErrnoError(44);
    }
    flags = typeof flags == "string" ? FS.modeStringToFlags(flags) : flags;
    mode = typeof mode == "undefined" ? 438 : mode;
    if (flags & 64) {
      mode = mode & 4095 | 32768;
    } else {
      mode = 0;
    }
    var node;
    if (typeof path == "object") {
      node = path;
    } else {
      path = PATH.normalize(path);
      try {
        var lookup = FS.lookupPath(path, { follow: !(flags & 131072) });
        node = lookup.node;
      } catch (e) {
      }
    }
    var created = false;
    if (flags & 64) {
      if (node) {
        if (flags & 128) {
          throw new FS.ErrnoError(20);
        }
      } else {
        node = FS.mknod(path, mode, 0);
        created = true;
      }
    }
    if (!node) {
      throw new FS.ErrnoError(44);
    }
    if (FS.isChrdev(node.mode)) {
      flags &= ~512;
    }
    if (flags & 65536 && !FS.isDir(node.mode)) {
      throw new FS.ErrnoError(54);
    }
    if (!created) {
      var errCode = FS.mayOpen(node, flags);
      if (errCode) {
        throw new FS.ErrnoError(errCode);
      }
    }
    if (flags & 512) {
      FS.truncate(node, 0);
    }
    flags &= ~(128 | 512 | 131072);
    var stream = FS.createStream({ node, path: FS.getPath(node), flags, seekable: true, position: 0, stream_ops: node.stream_ops, ungotten: [], error: false }, fd_start, fd_end);
    if (stream.stream_ops.open) {
      stream.stream_ops.open(stream);
    }
    if (Module["logReadFiles"] && !(flags & 1)) {
      if (!FS.readFiles) FS.readFiles = {};
      if (!(path in FS.readFiles)) {
        FS.readFiles[path] = 1;
      }
    }
    return stream;
  }, close: (stream) => {
    if (FS.isClosed(stream)) {
      throw new FS.ErrnoError(8);
    }
    if (stream.getdents) stream.getdents = null;
    try {
      if (stream.stream_ops.close) {
        stream.stream_ops.close(stream);
      }
    } catch (e) {
      throw e;
    } finally {
      FS.closeStream(stream.fd);
    }
    stream.fd = null;
  }, isClosed: (stream) => {
    return stream.fd === null;
  }, llseek: (stream, offset, whence) => {
    if (FS.isClosed(stream)) {
      throw new FS.ErrnoError(8);
    }
    if (!stream.seekable || !stream.stream_ops.llseek) {
      throw new FS.ErrnoError(70);
    }
    if (whence != 0 && whence != 1 && whence != 2) {
      throw new FS.ErrnoError(28);
    }
    stream.position = stream.stream_ops.llseek(stream, offset, whence);
    stream.ungotten = [];
    return stream.position;
  }, read: (stream, buffer2, offset, length, position) => {
    if (length < 0 || position < 0) {
      throw new FS.ErrnoError(28);
    }
    if (FS.isClosed(stream)) {
      throw new FS.ErrnoError(8);
    }
    if ((stream.flags & 2097155) === 1) {
      throw new FS.ErrnoError(8);
    }
    if (FS.isDir(stream.node.mode)) {
      throw new FS.ErrnoError(31);
    }
    if (!stream.stream_ops.read) {
      throw new FS.ErrnoError(28);
    }
    var seeking = typeof position != "undefined";
    if (!seeking) {
      position = stream.position;
    } else if (!stream.seekable) {
      throw new FS.ErrnoError(70);
    }
    var bytesRead = stream.stream_ops.read(stream, buffer2, offset, length, position);
    if (!seeking) stream.position += bytesRead;
    return bytesRead;
  }, write: (stream, buffer2, offset, length, position, canOwn) => {
    if (length < 0 || position < 0) {
      throw new FS.ErrnoError(28);
    }
    if (FS.isClosed(stream)) {
      throw new FS.ErrnoError(8);
    }
    if ((stream.flags & 2097155) === 0) {
      throw new FS.ErrnoError(8);
    }
    if (FS.isDir(stream.node.mode)) {
      throw new FS.ErrnoError(31);
    }
    if (!stream.stream_ops.write) {
      throw new FS.ErrnoError(28);
    }
    if (stream.seekable && stream.flags & 1024) {
      FS.llseek(stream, 0, 2);
    }
    var seeking = typeof position != "undefined";
    if (!seeking) {
      position = stream.position;
    } else if (!stream.seekable) {
      throw new FS.ErrnoError(70);
    }
    var bytesWritten = stream.stream_ops.write(stream, buffer2, offset, length, position, canOwn);
    if (!seeking) stream.position += bytesWritten;
    return bytesWritten;
  }, allocate: (stream, offset, length) => {
    if (FS.isClosed(stream)) {
      throw new FS.ErrnoError(8);
    }
    if (offset < 0 || length <= 0) {
      throw new FS.ErrnoError(28);
    }
    if ((stream.flags & 2097155) === 0) {
      throw new FS.ErrnoError(8);
    }
    if (!FS.isFile(stream.node.mode) && !FS.isDir(stream.node.mode)) {
      throw new FS.ErrnoError(43);
    }
    if (!stream.stream_ops.allocate) {
      throw new FS.ErrnoError(138);
    }
    stream.stream_ops.allocate(stream, offset, length);
  }, mmap: (stream, address, length, position, prot, flags) => {
    if ((prot & 2) !== 0 && (flags & 2) === 0 && (stream.flags & 2097155) !== 2) {
      throw new FS.ErrnoError(2);
    }
    if ((stream.flags & 2097155) === 1) {
      throw new FS.ErrnoError(2);
    }
    if (!stream.stream_ops.mmap) {
      throw new FS.ErrnoError(43);
    }
    return stream.stream_ops.mmap(stream, address, length, position, prot, flags);
  }, msync: (stream, buffer2, offset, length, mmapFlags) => {
    if (!stream || !stream.stream_ops.msync) {
      return 0;
    }
    return stream.stream_ops.msync(stream, buffer2, offset, length, mmapFlags);
  }, munmap: (stream) => 0, ioctl: (stream, cmd, arg) => {
    if (!stream.stream_ops.ioctl) {
      throw new FS.ErrnoError(59);
    }
    return stream.stream_ops.ioctl(stream, cmd, arg);
  }, readFile: (path, opts = {}) => {
    opts.flags = opts.flags || 0;
    opts.encoding = opts.encoding || "binary";
    if (opts.encoding !== "utf8" && opts.encoding !== "binary") {
      throw new Error('Invalid encoding type "' + opts.encoding + '"');
    }
    var ret;
    var stream = FS.open(path, opts.flags);
    var stat = FS.stat(path);
    var length = stat.size;
    var buf = new Uint8Array(length);
    FS.read(stream, buf, 0, length, 0);
    if (opts.encoding === "utf8") {
      ret = UTF8ArrayToString(buf, 0);
    } else if (opts.encoding === "binary") {
      ret = buf;
    }
    FS.close(stream);
    return ret;
  }, writeFile: (path, data, opts = {}) => {
    opts.flags = opts.flags || 577;
    var stream = FS.open(path, opts.flags, opts.mode);
    if (typeof data == "string") {
      var buf = new Uint8Array(lengthBytesUTF8(data) + 1);
      var actualNumBytes = stringToUTF8Array(data, buf, 0, buf.length);
      FS.write(stream, buf, 0, actualNumBytes, void 0, opts.canOwn);
    } else if (ArrayBuffer.isView(data)) {
      FS.write(stream, data, 0, data.byteLength, void 0, opts.canOwn);
    } else {
      throw new Error("Unsupported data type");
    }
    FS.close(stream);
  }, cwd: () => FS.currentPath, chdir: (path) => {
    var lookup = FS.lookupPath(path, { follow: true });
    if (lookup.node === null) {
      throw new FS.ErrnoError(44);
    }
    if (!FS.isDir(lookup.node.mode)) {
      throw new FS.ErrnoError(54);
    }
    var errCode = FS.nodePermissions(lookup.node, "x");
    if (errCode) {
      throw new FS.ErrnoError(errCode);
    }
    FS.currentPath = lookup.path;
  }, createDefaultDirectories: () => {
    FS.mkdir("/tmp");
    FS.mkdir("/home");
    FS.mkdir("/home/web_user");
  }, createDefaultDevices: () => {
    FS.mkdir("/dev");
    FS.registerDevice(FS.makedev(1, 3), { read: () => 0, write: (stream, buffer2, offset, length, pos) => length });
    FS.mkdev("/dev/null", FS.makedev(1, 3));
    TTY.register(FS.makedev(5, 0), TTY.default_tty_ops);
    TTY.register(FS.makedev(6, 0), TTY.default_tty1_ops);
    FS.mkdev("/dev/tty", FS.makedev(5, 0));
    FS.mkdev("/dev/tty1", FS.makedev(6, 0));
    var random_device = getRandomDevice();
    FS.createDevice("/dev", "random", random_device);
    FS.createDevice("/dev", "urandom", random_device);
    FS.mkdir("/dev/shm");
    FS.mkdir("/dev/shm/tmp");
  }, createSpecialDirectories: () => {
    FS.mkdir("/proc");
    var proc_self = FS.mkdir("/proc/self");
    FS.mkdir("/proc/self/fd");
    FS.mount({ mount: () => {
      var node = FS.createNode(proc_self, "fd", 16384 | 511, 73);
      node.node_ops = { lookup: (parent, name) => {
        var fd = +name;
        var stream = FS.getStream(fd);
        if (!stream) throw new FS.ErrnoError(8);
        var ret = { parent: null, mount: { mountpoint: "fake" }, node_ops: { readlink: () => stream.path } };
        ret.parent = ret;
        return ret;
      } };
      return node;
    } }, {}, "/proc/self/fd");
  }, createStandardStreams: () => {
    if (Module["stdin"]) {
      FS.createDevice("/dev", "stdin", Module["stdin"]);
    } else {
      FS.symlink("/dev/tty", "/dev/stdin");
    }
    if (Module["stdout"]) {
      FS.createDevice("/dev", "stdout", null, Module["stdout"]);
    } else {
      FS.symlink("/dev/tty", "/dev/stdout");
    }
    if (Module["stderr"]) {
      FS.createDevice("/dev", "stderr", null, Module["stderr"]);
    } else {
      FS.symlink("/dev/tty1", "/dev/stderr");
    }
    var stdin = FS.open("/dev/stdin", 0);
    var stdout = FS.open("/dev/stdout", 1);
    var stderr = FS.open("/dev/stderr", 1);
  }, ensureErrnoError: () => {
    if (FS.ErrnoError) return;
    FS.ErrnoError = function ErrnoError(errno, node) {
      this.node = node;
      this.setErrno = function(errno2) {
        this.errno = errno2;
      };
      this.setErrno(errno);
      this.message = "FS error";
    };
    FS.ErrnoError.prototype = new Error();
    FS.ErrnoError.prototype.constructor = FS.ErrnoError;
    [44].forEach((code) => {
      FS.genericErrors[code] = new FS.ErrnoError(code);
      FS.genericErrors[code].stack = "<generic error, no stack>";
    });
  }, staticInit: () => {
    FS.ensureErrnoError();
    FS.nameTable = new Array(4096);
    FS.mount(MEMFS, {}, "/");
    FS.createDefaultDirectories();
    FS.createDefaultDevices();
    FS.createSpecialDirectories();
    FS.filesystems = { "MEMFS": MEMFS };
  }, init: (input, output, error) => {
    FS.init.initialized = true;
    FS.ensureErrnoError();
    Module["stdin"] = input || Module["stdin"];
    Module["stdout"] = output || Module["stdout"];
    Module["stderr"] = error || Module["stderr"];
    FS.createStandardStreams();
  }, quit: () => {
    FS.init.initialized = false;
    for (var i = 0; i < FS.streams.length; i++) {
      var stream = FS.streams[i];
      if (!stream) {
        continue;
      }
      FS.close(stream);
    }
  }, getMode: (canRead, canWrite) => {
    var mode = 0;
    if (canRead) mode |= 292 | 73;
    if (canWrite) mode |= 146;
    return mode;
  }, findObject: (path, dontResolveLastLink) => {
    var ret = FS.analyzePath(path, dontResolveLastLink);
    if (ret.exists) {
      return ret.object;
    } else {
      return null;
    }
  }, analyzePath: (path, dontResolveLastLink) => {
    try {
      var lookup = FS.lookupPath(path, { follow: !dontResolveLastLink });
      path = lookup.path;
    } catch (e) {
    }
    var ret = { isRoot: false, exists: false, error: 0, name: null, path: null, object: null, parentExists: false, parentPath: null, parentObject: null };
    try {
      var lookup = FS.lookupPath(path, { parent: true });
      ret.parentExists = true;
      ret.parentPath = lookup.path;
      ret.parentObject = lookup.node;
      ret.name = PATH.basename(path);
      lookup = FS.lookupPath(path, { follow: !dontResolveLastLink });
      ret.exists = true;
      ret.path = lookup.path;
      ret.object = lookup.node;
      ret.name = lookup.node.name;
      ret.isRoot = lookup.path === "/";
    } catch (e) {
      ret.error = e.errno;
    }
    return ret;
  }, createPath: (parent, path, canRead, canWrite) => {
    parent = typeof parent == "string" ? parent : FS.getPath(parent);
    var parts = path.split("/").reverse();
    while (parts.length) {
      var part = parts.pop();
      if (!part) continue;
      var current = PATH.join2(parent, part);
      try {
        FS.mkdir(current);
      } catch (e) {
      }
      parent = current;
    }
    return current;
  }, createFile: (parent, name, properties, canRead, canWrite) => {
    var path = PATH.join2(typeof parent == "string" ? parent : FS.getPath(parent), name);
    var mode = FS.getMode(canRead, canWrite);
    return FS.create(path, mode);
  }, createDataFile: (parent, name, data, canRead, canWrite, canOwn) => {
    var path = name;
    if (parent) {
      parent = typeof parent == "string" ? parent : FS.getPath(parent);
      path = name ? PATH.join2(parent, name) : parent;
    }
    var mode = FS.getMode(canRead, canWrite);
    var node = FS.create(path, mode);
    if (data) {
      if (typeof data == "string") {
        var arr = new Array(data.length);
        for (var i = 0, len = data.length; i < len; ++i) arr[i] = data.charCodeAt(i);
        data = arr;
      }
      FS.chmod(node, mode | 146);
      var stream = FS.open(node, 577);
      FS.write(stream, data, 0, data.length, 0, canOwn);
      FS.close(stream);
      FS.chmod(node, mode);
    }
    return node;
  }, createDevice: (parent, name, input, output) => {
    var path = PATH.join2(typeof parent == "string" ? parent : FS.getPath(parent), name);
    var mode = FS.getMode(!!input, !!output);
    if (!FS.createDevice.major) FS.createDevice.major = 64;
    var dev = FS.makedev(FS.createDevice.major++, 0);
    FS.registerDevice(dev, { open: (stream) => {
      stream.seekable = false;
    }, close: (stream) => {
      if (output && output.buffer && output.buffer.length) {
        output(10);
      }
    }, read: (stream, buffer2, offset, length, pos) => {
      var bytesRead = 0;
      for (var i = 0; i < length; i++) {
        var result;
        try {
          result = input();
        } catch (e) {
          throw new FS.ErrnoError(29);
        }
        if (result === void 0 && bytesRead === 0) {
          throw new FS.ErrnoError(6);
        }
        if (result === null || result === void 0) break;
        bytesRead++;
        buffer2[offset + i] = result;
      }
      if (bytesRead) {
        stream.node.timestamp = Date.now();
      }
      return bytesRead;
    }, write: (stream, buffer2, offset, length, pos) => {
      for (var i = 0; i < length; i++) {
        try {
          output(buffer2[offset + i]);
        } catch (e) {
          throw new FS.ErrnoError(29);
        }
      }
      if (length) {
        stream.node.timestamp = Date.now();
      }
      return i;
    } });
    return FS.mkdev(path, mode, dev);
  }, forceLoadFile: (obj) => {
    if (obj.isDevice || obj.isFolder || obj.link || obj.contents) return true;
    if (typeof XMLHttpRequest != "undefined") {
      throw new Error("Lazy loading should have been performed (contents set) in createLazyFile, but it was not. Lazy loading only works in web workers. Use --embed-file or --preload-file in emcc on the main thread.");
    } else if (read_) {
      try {
        obj.contents = intArrayFromString(read_(obj.url), true);
        obj.usedBytes = obj.contents.length;
      } catch (e) {
        throw new FS.ErrnoError(29);
      }
    } else {
      throw new Error("Cannot load without read() or XMLHttpRequest.");
    }
  }, createLazyFile: (parent, name, url, canRead, canWrite) => {
    function LazyUint8Array() {
      this.lengthKnown = false;
      this.chunks = [];
    }
    LazyUint8Array.prototype.get = function LazyUint8Array_get(idx) {
      if (idx > this.length - 1 || idx < 0) {
        return void 0;
      }
      var chunkOffset = idx % this.chunkSize;
      var chunkNum = idx / this.chunkSize | 0;
      return this.getter(chunkNum)[chunkOffset];
    };
    LazyUint8Array.prototype.setDataGetter = function LazyUint8Array_setDataGetter(getter) {
      this.getter = getter;
    };
    LazyUint8Array.prototype.cacheLength = function LazyUint8Array_cacheLength() {
      var xhr = new XMLHttpRequest();
      xhr.open("HEAD", url, false);
      xhr.send(null);
      if (!(xhr.status >= 200 && xhr.status < 300 || xhr.status === 304)) throw new Error("Couldn't load " + url + ". Status: " + xhr.status);
      var datalength = Number(xhr.getResponseHeader("Content-length"));
      var header;
      var hasByteServing = (header = xhr.getResponseHeader("Accept-Ranges")) && header === "bytes";
      var usesGzip = (header = xhr.getResponseHeader("Content-Encoding")) && header === "gzip";
      var chunkSize = 1024 * 1024;
      if (!hasByteServing) chunkSize = datalength;
      var doXHR = (from, to) => {
        if (from > to) throw new Error("invalid range (" + from + ", " + to + ") or no bytes requested!");
        if (to > datalength - 1) throw new Error("only " + datalength + " bytes available! programmer error!");
        var xhr2 = new XMLHttpRequest();
        xhr2.open("GET", url, false);
        if (datalength !== chunkSize) xhr2.setRequestHeader("Range", "bytes=" + from + "-" + to);
        xhr2.responseType = "arraybuffer";
        if (xhr2.overrideMimeType) {
          xhr2.overrideMimeType("text/plain; charset=x-user-defined");
        }
        xhr2.send(null);
        if (!(xhr2.status >= 200 && xhr2.status < 300 || xhr2.status === 304)) throw new Error("Couldn't load " + url + ". Status: " + xhr2.status);
        if (xhr2.response !== void 0) {
          return new Uint8Array(xhr2.response || []);
        } else {
          return intArrayFromString(xhr2.responseText || "", true);
        }
      };
      var lazyArray2 = this;
      lazyArray2.setDataGetter((chunkNum) => {
        var start = chunkNum * chunkSize;
        var end = (chunkNum + 1) * chunkSize - 1;
        end = Math.min(end, datalength - 1);
        if (typeof lazyArray2.chunks[chunkNum] == "undefined") {
          lazyArray2.chunks[chunkNum] = doXHR(start, end);
        }
        if (typeof lazyArray2.chunks[chunkNum] == "undefined") throw new Error("doXHR failed!");
        return lazyArray2.chunks[chunkNum];
      });
      if (usesGzip || !datalength) {
        chunkSize = datalength = 1;
        datalength = this.getter(0).length;
        chunkSize = datalength;
        out("LazyFiles on gzip forces download of the whole file when length is accessed");
      }
      this._length = datalength;
      this._chunkSize = chunkSize;
      this.lengthKnown = true;
    };
    if (typeof XMLHttpRequest != "undefined") {
      if (!ENVIRONMENT_IS_WORKER) throw "Cannot do synchronous binary XHRs outside webworkers in modern browsers. Use --embed-file or --preload-file in emcc";
      var lazyArray = new LazyUint8Array();
      Object.defineProperties(lazyArray, { length: { get: function() {
        if (!this.lengthKnown) {
          this.cacheLength();
        }
        return this._length;
      } }, chunkSize: { get: function() {
        if (!this.lengthKnown) {
          this.cacheLength();
        }
        return this._chunkSize;
      } } });
      var properties = { isDevice: false, contents: lazyArray };
    } else {
      var properties = { isDevice: false, url };
    }
    var node = FS.createFile(parent, name, properties, canRead, canWrite);
    if (properties.contents) {
      node.contents = properties.contents;
    } else if (properties.url) {
      node.contents = null;
      node.url = properties.url;
    }
    Object.defineProperties(node, { usedBytes: { get: function() {
      return this.contents.length;
    } } });
    var stream_ops = {};
    var keys = Object.keys(node.stream_ops);
    keys.forEach((key) => {
      var fn = node.stream_ops[key];
      stream_ops[key] = function forceLoadLazyFile() {
        FS.forceLoadFile(node);
        return fn.apply(null, arguments);
      };
    });
    stream_ops.read = (stream, buffer2, offset, length, position) => {
      FS.forceLoadFile(node);
      var contents = stream.node.contents;
      if (position >= contents.length) return 0;
      var size = Math.min(contents.length - position, length);
      if (contents.slice) {
        for (var i = 0; i < size; i++) {
          buffer2[offset + i] = contents[position + i];
        }
      } else {
        for (var i = 0; i < size; i++) {
          buffer2[offset + i] = contents.get(position + i);
        }
      }
      return size;
    };
    node.stream_ops = stream_ops;
    return node;
  }, createPreloadedFile: (parent, name, url, canRead, canWrite, onload, onerror, dontCreateFile, canOwn, preFinish) => {
    var fullname = name ? PATH_FS.resolve(PATH.join2(parent, name)) : parent;
    var dep = getUniqueRunDependency("cp " + fullname);
    function processData(byteArray) {
      function finish(byteArray2) {
        if (preFinish) preFinish();
        if (!dontCreateFile) {
          FS.createDataFile(parent, name, byteArray2, canRead, canWrite, canOwn);
        }
        if (onload) onload();
        removeRunDependency(dep);
      }
      if (Browser.handledByPreloadPlugin(byteArray, fullname, finish, () => {
        if (onerror) onerror();
        removeRunDependency(dep);
      })) {
        return;
      }
      finish(byteArray);
    }
    addRunDependency(dep);
    if (typeof url == "string") {
      asyncLoad(url, (byteArray) => processData(byteArray), onerror);
    } else {
      processData(url);
    }
  }, indexedDB: () => {
    return window.indexedDB || window.mozIndexedDB || window.webkitIndexedDB || window.msIndexedDB;
  }, DB_NAME: () => {
    return "EM_FS_" + window.location.pathname;
  }, DB_VERSION: 20, DB_STORE_NAME: "FILE_DATA", saveFilesToDB: (paths, onload, onerror) => {
    onload = onload || (() => {
    });
    onerror = onerror || (() => {
    });
    var indexedDB = FS.indexedDB();
    try {
      var openRequest = indexedDB.open(FS.DB_NAME(), FS.DB_VERSION);
    } catch (e) {
      return onerror(e);
    }
    openRequest.onupgradeneeded = () => {
      out("creating db");
      var db = openRequest.result;
      db.createObjectStore(FS.DB_STORE_NAME);
    };
    openRequest.onsuccess = () => {
      var db = openRequest.result;
      var transaction = db.transaction([FS.DB_STORE_NAME], "readwrite");
      var files = transaction.objectStore(FS.DB_STORE_NAME);
      var ok = 0, fail = 0, total = paths.length;
      function finish() {
        if (fail == 0) onload();
        else onerror();
      }
      paths.forEach((path) => {
        var putRequest = files.put(FS.analyzePath(path).object.contents, path);
        putRequest.onsuccess = () => {
          ok++;
          if (ok + fail == total) finish();
        };
        putRequest.onerror = () => {
          fail++;
          if (ok + fail == total) finish();
        };
      });
      transaction.onerror = onerror;
    };
    openRequest.onerror = onerror;
  }, loadFilesFromDB: (paths, onload, onerror) => {
    onload = onload || (() => {
    });
    onerror = onerror || (() => {
    });
    var indexedDB = FS.indexedDB();
    try {
      var openRequest = indexedDB.open(FS.DB_NAME(), FS.DB_VERSION);
    } catch (e) {
      return onerror(e);
    }
    openRequest.onupgradeneeded = onerror;
    openRequest.onsuccess = () => {
      var db = openRequest.result;
      try {
        var transaction = db.transaction([FS.DB_STORE_NAME], "readonly");
      } catch (e) {
        onerror(e);
        return;
      }
      var files = transaction.objectStore(FS.DB_STORE_NAME);
      var ok = 0, fail = 0, total = paths.length;
      function finish() {
        if (fail == 0) onload();
        else onerror();
      }
      paths.forEach((path) => {
        var getRequest = files.get(path);
        getRequest.onsuccess = () => {
          if (FS.analyzePath(path).exists) {
            FS.unlink(path);
          }
          FS.createDataFile(PATH.dirname(path), PATH.basename(path), getRequest.result, true, true, true);
          ok++;
          if (ok + fail == total) finish();
        };
        getRequest.onerror = () => {
          fail++;
          if (ok + fail == total) finish();
        };
      });
      transaction.onerror = onerror;
    };
    openRequest.onerror = onerror;
  } };
  var SYSCALLS = { DEFAULT_POLLMASK: 5, calculateAt: function(dirfd, path, allowEmpty) {
    if (path[0] === "/") {
      return path;
    }
    var dir;
    if (dirfd === -100) {
      dir = FS.cwd();
    } else {
      var dirstream = FS.getStream(dirfd);
      if (!dirstream) throw new FS.ErrnoError(8);
      dir = dirstream.path;
    }
    if (path.length == 0) {
      if (!allowEmpty) {
        throw new FS.ErrnoError(44);
      }
      return dir;
    }
    return PATH.join2(dir, path);
  }, doStat: function(func, path, buf) {
    try {
      var stat = func(path);
    } catch (e) {
      if (e && e.node && PATH.normalize(path) !== PATH.normalize(FS.getPath(e.node))) {
        return -54;
      }
      throw e;
    }
    HEAP32[buf >> 2] = stat.dev;
    HEAP32[buf + 4 >> 2] = 0;
    HEAP32[buf + 8 >> 2] = stat.ino;
    HEAP32[buf + 12 >> 2] = stat.mode;
    HEAP32[buf + 16 >> 2] = stat.nlink;
    HEAP32[buf + 20 >> 2] = stat.uid;
    HEAP32[buf + 24 >> 2] = stat.gid;
    HEAP32[buf + 28 >> 2] = stat.rdev;
    HEAP32[buf + 32 >> 2] = 0;
    tempI64 = [stat.size >>> 0, (tempDouble = stat.size, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? (Math.min(+Math.floor(tempDouble / 4294967296), 4294967295) | 0) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 40 >> 2] = tempI64[0], HEAP32[buf + 44 >> 2] = tempI64[1];
    HEAP32[buf + 48 >> 2] = 4096;
    HEAP32[buf + 52 >> 2] = stat.blocks;
    HEAP32[buf + 56 >> 2] = stat.atime.getTime() / 1e3 | 0;
    HEAP32[buf + 60 >> 2] = 0;
    HEAP32[buf + 64 >> 2] = stat.mtime.getTime() / 1e3 | 0;
    HEAP32[buf + 68 >> 2] = 0;
    HEAP32[buf + 72 >> 2] = stat.ctime.getTime() / 1e3 | 0;
    HEAP32[buf + 76 >> 2] = 0;
    tempI64 = [stat.ino >>> 0, (tempDouble = stat.ino, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? (Math.min(+Math.floor(tempDouble / 4294967296), 4294967295) | 0) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[buf + 80 >> 2] = tempI64[0], HEAP32[buf + 84 >> 2] = tempI64[1];
    return 0;
  }, doMsync: function(addr, stream, len, flags, offset) {
    var buffer2 = HEAPU8.slice(addr, addr + len);
    FS.msync(stream, buffer2, offset, len, flags);
  }, doMkdir: function(path, mode) {
    path = PATH.normalize(path);
    if (path[path.length - 1] === "/") path = path.substr(0, path.length - 1);
    FS.mkdir(path, mode, 0);
    return 0;
  }, doMknod: function(path, mode, dev) {
    switch (mode & 61440) {
      case 32768:
      case 8192:
      case 24576:
      case 4096:
      case 49152:
        break;
      default:
        return -28;
    }
    FS.mknod(path, mode, dev);
    return 0;
  }, doReadlink: function(path, buf, bufsize) {
    if (bufsize <= 0) return -28;
    var ret = FS.readlink(path);
    var len = Math.min(bufsize, lengthBytesUTF8(ret));
    var endChar = HEAP8[buf + len];
    stringToUTF8(ret, buf, bufsize + 1);
    HEAP8[buf + len] = endChar;
    return len;
  }, doAccess: function(path, amode) {
    if (amode & ~7) {
      return -28;
    }
    var lookup = FS.lookupPath(path, { follow: true });
    var node = lookup.node;
    if (!node) {
      return -44;
    }
    var perms = "";
    if (amode & 4) perms += "r";
    if (amode & 2) perms += "w";
    if (amode & 1) perms += "x";
    if (perms && FS.nodePermissions(node, perms)) {
      return -2;
    }
    return 0;
  }, doDup: function(path, flags, suggestFD) {
    var suggest = FS.getStream(suggestFD);
    if (suggest) FS.close(suggest);
    return FS.open(path, flags, 0, suggestFD, suggestFD).fd;
  }, doReadv: function(stream, iov, iovcnt, offset) {
    var ret = 0;
    for (var i = 0; i < iovcnt; i++) {
      var ptr = HEAP32[iov + i * 8 >> 2];
      var len = HEAP32[iov + (i * 8 + 4) >> 2];
      var curr = FS.read(stream, HEAP8, ptr, len, offset);
      if (curr < 0) return -1;
      ret += curr;
      if (curr < len) break;
    }
    return ret;
  }, doWritev: function(stream, iov, iovcnt, offset) {
    var ret = 0;
    for (var i = 0; i < iovcnt; i++) {
      var ptr = HEAP32[iov + i * 8 >> 2];
      var len = HEAP32[iov + (i * 8 + 4) >> 2];
      var curr = FS.write(stream, HEAP8, ptr, len, offset);
      if (curr < 0) return -1;
      ret += curr;
    }
    return ret;
  }, varargs: void 0, get: function() {
    SYSCALLS.varargs += 4;
    var ret = HEAP32[SYSCALLS.varargs - 4 >> 2];
    return ret;
  }, getStr: function(ptr) {
    var ret = UTF8ToString(ptr);
    return ret;
  }, getStreamFromFD: function(fd) {
    var stream = FS.getStream(fd);
    if (!stream) throw new FS.ErrnoError(8);
    return stream;
  }, get64: function(low, high) {
    return low;
  } };
  function ___syscall__newselect(nfds, readfds, writefds, exceptfds, timeout) {
    try {
      var total = 0;
      var srcReadLow = readfds ? HEAP32[readfds >> 2] : 0, srcReadHigh = readfds ? HEAP32[readfds + 4 >> 2] : 0;
      var srcWriteLow = writefds ? HEAP32[writefds >> 2] : 0, srcWriteHigh = writefds ? HEAP32[writefds + 4 >> 2] : 0;
      var srcExceptLow = exceptfds ? HEAP32[exceptfds >> 2] : 0, srcExceptHigh = exceptfds ? HEAP32[exceptfds + 4 >> 2] : 0;
      var dstReadLow = 0, dstReadHigh = 0;
      var dstWriteLow = 0, dstWriteHigh = 0;
      var dstExceptLow = 0, dstExceptHigh = 0;
      var allLow = (readfds ? HEAP32[readfds >> 2] : 0) | (writefds ? HEAP32[writefds >> 2] : 0) | (exceptfds ? HEAP32[exceptfds >> 2] : 0);
      var allHigh = (readfds ? HEAP32[readfds + 4 >> 2] : 0) | (writefds ? HEAP32[writefds + 4 >> 2] : 0) | (exceptfds ? HEAP32[exceptfds + 4 >> 2] : 0);
      var check = function(fd2, low, high, val) {
        return fd2 < 32 ? low & val : high & val;
      };
      for (var fd = 0; fd < nfds; fd++) {
        var mask = 1 << fd % 32;
        if (!check(fd, allLow, allHigh, mask)) {
          continue;
        }
        var stream = FS.getStream(fd);
        if (!stream) throw new FS.ErrnoError(8);
        var flags = SYSCALLS.DEFAULT_POLLMASK;
        if (stream.stream_ops.poll) {
          flags = stream.stream_ops.poll(stream);
        }
        if (flags & 1 && check(fd, srcReadLow, srcReadHigh, mask)) {
          fd < 32 ? dstReadLow = dstReadLow | mask : dstReadHigh = dstReadHigh | mask;
          total++;
        }
        if (flags & 4 && check(fd, srcWriteLow, srcWriteHigh, mask)) {
          fd < 32 ? dstWriteLow = dstWriteLow | mask : dstWriteHigh = dstWriteHigh | mask;
          total++;
        }
        if (flags & 2 && check(fd, srcExceptLow, srcExceptHigh, mask)) {
          fd < 32 ? dstExceptLow = dstExceptLow | mask : dstExceptHigh = dstExceptHigh | mask;
          total++;
        }
      }
      if (readfds) {
        HEAP32[readfds >> 2] = dstReadLow;
        HEAP32[readfds + 4 >> 2] = dstReadHigh;
      }
      if (writefds) {
        HEAP32[writefds >> 2] = dstWriteLow;
        HEAP32[writefds + 4 >> 2] = dstWriteHigh;
      }
      if (exceptfds) {
        HEAP32[exceptfds >> 2] = dstExceptLow;
        HEAP32[exceptfds + 4 >> 2] = dstExceptHigh;
      }
      return total;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  var SOCKFS = { mount: function(mount) {
    Module["websocket"] = Module["websocket"] && "object" === typeof Module["websocket"] ? Module["websocket"] : {};
    Module["websocket"]._callbacks = {};
    Module["websocket"]["on"] = function(event, callback) {
      if ("function" === typeof callback) {
        this._callbacks[event] = callback;
      }
      return this;
    };
    Module["websocket"].emit = function(event, param) {
      if ("function" === typeof this._callbacks[event]) {
        this._callbacks[event].call(this, param);
      }
    };
    return FS.createNode(null, "/", 16384 | 511, 0);
  }, createSocket: function(family, type, protocol) {
    type &= ~526336;
    var streaming = type == 1;
    if (protocol) {
      assert(streaming == (protocol == 6));
    }
    var sock = { family, type, protocol, server: null, error: null, peers: {}, pending: [], recv_queue: [], sock_ops: SOCKFS.websocket_sock_ops };
    var name = SOCKFS.nextname();
    var node = FS.createNode(SOCKFS.root, name, 49152, 0);
    node.sock = sock;
    var stream = FS.createStream({ path: name, node, flags: 2, seekable: false, stream_ops: SOCKFS.stream_ops });
    sock.stream = stream;
    return sock;
  }, getSocket: function(fd) {
    var stream = FS.getStream(fd);
    if (!stream || !FS.isSocket(stream.node.mode)) {
      return null;
    }
    return stream.node.sock;
  }, stream_ops: { poll: function(stream) {
    var sock = stream.node.sock;
    return sock.sock_ops.poll(sock);
  }, ioctl: function(stream, request, varargs) {
    var sock = stream.node.sock;
    return sock.sock_ops.ioctl(sock, request, varargs);
  }, read: function(stream, buffer2, offset, length, position) {
    var sock = stream.node.sock;
    var msg = sock.sock_ops.recvmsg(sock, length);
    if (!msg) {
      return 0;
    }
    buffer2.set(msg.buffer, offset);
    return msg.buffer.length;
  }, write: function(stream, buffer2, offset, length, position) {
    var sock = stream.node.sock;
    return sock.sock_ops.sendmsg(sock, buffer2, offset, length);
  }, close: function(stream) {
    var sock = stream.node.sock;
    sock.sock_ops.close(sock);
  } }, nextname: function() {
    if (!SOCKFS.nextname.current) {
      SOCKFS.nextname.current = 0;
    }
    return "socket[" + SOCKFS.nextname.current++ + "]";
  }, websocket_sock_ops: { createPeer: function(sock, addr, port) {
    var ws;
    if (typeof addr == "object") {
      ws = addr;
      addr = null;
      port = null;
    }
    if (ws) {
      if (ws._socket) {
        addr = ws._socket.remoteAddress;
        port = ws._socket.remotePort;
      } else {
        var result = /ws[s]?:\/\/([^:]+):(\d+)/.exec(ws.url);
        if (!result) {
          throw new Error("WebSocket URL must be in the format ws(s)://address:port");
        }
        addr = result[1];
        port = parseInt(result[2], 10);
      }
    } else {
      try {
        var runtimeConfig = Module["websocket"] && "object" === typeof Module["websocket"];
        var url = "ws:#".replace("#", "//");
        if (runtimeConfig) {
          if ("string" === typeof Module["websocket"]["url"]) {
            url = Module["websocket"]["url"];
          }
        }
        if (url === "ws://" || url === "wss://") {
          var parts = addr.split("/");
          url = url + parts[0] + ":" + port + "/" + parts.slice(1).join("/");
        }
        var subProtocols = "binary";
        if (runtimeConfig) {
          if ("string" === typeof Module["websocket"]["subprotocol"]) {
            subProtocols = Module["websocket"]["subprotocol"];
          }
        }
        var opts = void 0;
        var parts = addr.split("/");
        if (!url.endsWith("/")) url += "/";
        url += parts[0] + ":" + port;
        if (subProtocols !== "null") {
          subProtocols = subProtocols.replace(/^ +| +$/g, "").split(/ *, */);
          opts = ENVIRONMENT_IS_NODE ? { "protocol": subProtocols.toString() } : subProtocols;
        }
        if (runtimeConfig && null === Module["websocket"]["subprotocol"]) {
          subProtocols = "null";
          opts = void 0;
        }
        var WebSocketConstructor;
        {
          WebSocketConstructor = WebSocket;
        }
        try {
          if (api.transport === "wisp") {
            ws = new WispWebSocket(url);
          } else if (api.transport === "wsproxy") {
            ws = new WebSocket(url);
          } else if (typeof api.transport === "string") {
            throw new TypeError("invalid transport type");
          } else {
            ws = new api.transport(url);
          }
        } catch (e) {
          error_msg("Error while creating a TCP connection: " + e);
          throw e;
        }
        ;
        ws.binaryType = "arraybuffer";
      } catch (e) {
        throw new FS.ErrnoError(23);
      }
    }
    var peer = { addr, port, socket: ws, dgram_send_queue: [] };
    SOCKFS.websocket_sock_ops.addPeer(sock, peer);
    SOCKFS.websocket_sock_ops.handlePeerEvents(sock, peer);
    if (sock.type === 2 && typeof sock.sport != "undefined") {
      peer.dgram_send_queue.push(new Uint8Array([255, 255, 255, 255, "p".charCodeAt(0), "o".charCodeAt(0), "r".charCodeAt(0), "t".charCodeAt(0), (sock.sport & 65280) >> 8, sock.sport & 255]));
    }
    return peer;
  }, getPeer: function(sock, addr, port) {
    return sock.peers[addr + ":" + port];
  }, addPeer: function(sock, peer) {
    sock.peers[peer.addr + ":" + peer.port] = peer;
  }, removePeer: function(sock, peer) {
    delete sock.peers[peer.addr + ":" + peer.port];
  }, handlePeerEvents: function(sock, peer) {
    var first = true;
    var handleOpen = function() {
      Module["websocket"].emit("open", sock.stream.fd);
      try {
        var queued = peer.dgram_send_queue.shift();
        while (queued) {
          peer.socket.send(queued);
          queued = peer.dgram_send_queue.shift();
        }
      } catch (e) {
        peer.socket.close();
      }
    };
    function handleMessage(data) {
      if (typeof data == "string") {
        var encoder = new TextEncoder();
        data = encoder.encode(data);
      } else {
        assert(data.byteLength !== void 0);
        if (data.byteLength == 0) {
          return;
        } else {
          data = new Uint8Array(data);
        }
      }
      var wasfirst = first;
      first = false;
      if (wasfirst && data.length === 10 && data[0] === 255 && data[1] === 255 && data[2] === 255 && data[3] === 255 && data[4] === "p".charCodeAt(0) && data[5] === "o".charCodeAt(0) && data[6] === "r".charCodeAt(0) && data[7] === "t".charCodeAt(0)) {
        var newport = data[8] << 8 | data[9];
        SOCKFS.websocket_sock_ops.removePeer(sock, peer);
        peer.port = newport;
        SOCKFS.websocket_sock_ops.addPeer(sock, peer);
        return;
      }
      sock.recv_queue.push({ addr: peer.addr, port: peer.port, data });
      Module["websocket"].emit("message", sock.stream.fd);
    }
    if (ENVIRONMENT_IS_NODE) {
      peer.socket.on("open", handleOpen);
      peer.socket.on("message", function(data, flags) {
        if (!flags.binary) {
          return;
        }
        handleMessage(new Uint8Array(data).buffer);
      });
      peer.socket.on("close", function() {
        Module["websocket"].emit("close", sock.stream.fd);
      });
      peer.socket.on("error", function(error) {
        sock.error = 14;
        Module["websocket"].emit("error", [sock.stream.fd, sock.error, "ECONNREFUSED: Connection refused"]);
      });
    } else {
      peer.socket.onopen = handleOpen;
      peer.socket.onclose = function() {
        Module["websocket"].emit("close", sock.stream.fd);
      };
      peer.socket.onmessage = function peer_socket_onmessage(event) {
        handleMessage(event.data);
      };
      peer.socket.onerror = function(error) {
        sock.error = 14;
        Module["websocket"].emit("error", [sock.stream.fd, sock.error, "ECONNREFUSED: Connection refused"]);
      };
    }
  }, poll: function(sock) {
    if (sock.type === 1 && sock.server) {
      return sock.pending.length ? 64 | 1 : 0;
    }
    var mask = 0;
    var dest = sock.type === 1 ? SOCKFS.websocket_sock_ops.getPeer(sock, sock.daddr, sock.dport) : null;
    if (sock.recv_queue.length || !dest || dest && dest.socket.readyState === dest.socket.CLOSING || dest && dest.socket.readyState === dest.socket.CLOSED) {
      mask |= 64 | 1;
    }
    if (!dest || dest && dest.socket.readyState === dest.socket.OPEN) {
      mask |= 4;
    }
    if (dest && dest.socket.readyState === dest.socket.CLOSING || dest && dest.socket.readyState === dest.socket.CLOSED) {
      mask |= 16;
    }
    return mask;
  }, ioctl: function(sock, request, arg) {
    switch (request) {
      case 21531:
        var bytes = 0;
        if (sock.recv_queue.length) {
          bytes = sock.recv_queue[0].data.length;
        }
        HEAP32[arg >> 2] = bytes;
        return 0;
      default:
        return 28;
    }
  }, close: function(sock) {
    if (sock.server) {
      try {
        sock.server.close();
      } catch (e) {
      }
      sock.server = null;
    }
    var peers = Object.keys(sock.peers);
    for (var i = 0; i < peers.length; i++) {
      var peer = sock.peers[peers[i]];
      try {
        peer.socket.close();
      } catch (e) {
      }
      SOCKFS.websocket_sock_ops.removePeer(sock, peer);
    }
    return 0;
  }, bind: function(sock, addr, port) {
    if (typeof sock.saddr != "undefined" || typeof sock.sport != "undefined") {
      throw new FS.ErrnoError(28);
    }
    sock.saddr = addr;
    sock.sport = port;
    if (sock.type === 2) {
      if (sock.server) {
        sock.server.close();
        sock.server = null;
      }
      try {
        sock.sock_ops.listen(sock, 0);
      } catch (e) {
        if (!(e instanceof FS.ErrnoError)) throw e;
        if (e.errno !== 138) throw e;
      }
    }
  }, connect: function(sock, addr, port) {
    if (sock.server) {
      throw new FS.ErrnoError(138);
    }
    if (typeof sock.daddr != "undefined" && typeof sock.dport != "undefined") {
      var dest = SOCKFS.websocket_sock_ops.getPeer(sock, sock.daddr, sock.dport);
      if (dest) {
        if (dest.socket.readyState === dest.socket.CONNECTING) {
          throw new FS.ErrnoError(7);
        } else {
          throw new FS.ErrnoError(30);
        }
      }
    }
    var peer = SOCKFS.websocket_sock_ops.createPeer(sock, addr, port);
    sock.daddr = peer.addr;
    sock.dport = peer.port;
    throw new FS.ErrnoError(26);
  }, listen: function(sock, backlog) {
    if (!ENVIRONMENT_IS_NODE) {
      throw new FS.ErrnoError(138);
    }
  }, accept: function(listensock) {
    if (!listensock.server) {
      throw new FS.ErrnoError(28);
    }
    var newsock = listensock.pending.shift();
    newsock.stream.flags = listensock.stream.flags;
    return newsock;
  }, getname: function(sock, peer) {
    var addr, port;
    if (peer) {
      if (sock.daddr === void 0 || sock.dport === void 0) {
        throw new FS.ErrnoError(53);
      }
      addr = sock.daddr;
      port = sock.dport;
    } else {
      addr = sock.saddr || 0;
      port = sock.sport || 0;
    }
    return { addr, port };
  }, sendmsg: function(sock, buffer2, offset, length, addr, port) {
    if (sock.type === 2) {
      if (addr === void 0 || port === void 0) {
        addr = sock.daddr;
        port = sock.dport;
      }
      if (addr === void 0 || port === void 0) {
        throw new FS.ErrnoError(17);
      }
    } else {
      addr = sock.daddr;
      port = sock.dport;
    }
    var dest = SOCKFS.websocket_sock_ops.getPeer(sock, addr, port);
    if (sock.type === 1) {
      if (!dest || dest.socket.readyState === dest.socket.CLOSING || dest.socket.readyState === dest.socket.CLOSED) {
        throw new FS.ErrnoError(53);
      } else if (dest.socket.readyState === dest.socket.CONNECTING) {
        throw new FS.ErrnoError(6);
      }
    }
    if (ArrayBuffer.isView(buffer2)) {
      offset += buffer2.byteOffset;
      buffer2 = buffer2.buffer;
    }
    var data;
    data = buffer2.slice(offset, offset + length);
    if (sock.type === 2) {
      if (!dest || dest.socket.readyState !== dest.socket.OPEN) {
        if (!dest || dest.socket.readyState === dest.socket.CLOSING || dest.socket.readyState === dest.socket.CLOSED) {
          dest = SOCKFS.websocket_sock_ops.createPeer(sock, addr, port);
        }
        dest.dgram_send_queue.push(data);
        return length;
      }
    }
    try {
      dest.socket.send(data);
      return length;
    } catch (e) {
      throw new FS.ErrnoError(28);
    }
  }, recvmsg: function(sock, length) {
    if (sock.type === 1 && sock.server) {
      throw new FS.ErrnoError(53);
    }
    var queued = sock.recv_queue.shift();
    if (!queued) {
      if (sock.type === 1) {
        var dest = SOCKFS.websocket_sock_ops.getPeer(sock, sock.daddr, sock.dport);
        if (!dest) {
          throw new FS.ErrnoError(53);
        } else if (dest.socket.readyState === dest.socket.CLOSING || dest.socket.readyState === dest.socket.CLOSED) {
          return null;
        } else {
          throw new FS.ErrnoError(6);
        }
      } else {
        throw new FS.ErrnoError(6);
      }
    }
    var queuedLength = queued.data.byteLength || queued.data.length;
    var queuedOffset = queued.data.byteOffset || 0;
    var queuedBuffer = queued.data.buffer || queued.data;
    var bytesRead = Math.min(length, queuedLength);
    var res = { buffer: new Uint8Array(queuedBuffer, queuedOffset, bytesRead), addr: queued.addr, port: queued.port };
    if (sock.type === 1 && bytesRead < queuedLength) {
      var bytesRemaining = queuedLength - bytesRead;
      queued.data = new Uint8Array(queuedBuffer, queuedOffset + bytesRead, bytesRemaining);
      sock.recv_queue.unshift(queued);
    }
    return res;
  } } };
  function getSocketFromFD(fd) {
    var socket = SOCKFS.getSocket(fd);
    if (!socket) throw new FS.ErrnoError(8);
    return socket;
  }
  function setErrNo(value) {
    HEAP32[___errno_location() >> 2] = value;
    return value;
  }
  function inetNtop4(addr) {
    return (addr & 255) + "." + (addr >> 8 & 255) + "." + (addr >> 16 & 255) + "." + (addr >> 24 & 255);
  }
  function inetNtop6(ints) {
    var str = "";
    var word = 0;
    var longest = 0;
    var lastzero = 0;
    var zstart = 0;
    var len = 0;
    var i = 0;
    var parts = [ints[0] & 65535, ints[0] >> 16, ints[1] & 65535, ints[1] >> 16, ints[2] & 65535, ints[2] >> 16, ints[3] & 65535, ints[3] >> 16];
    var hasipv4 = true;
    var v4part = "";
    for (i = 0; i < 5; i++) {
      if (parts[i] !== 0) {
        hasipv4 = false;
        break;
      }
    }
    if (hasipv4) {
      v4part = inetNtop4(parts[6] | parts[7] << 16);
      if (parts[5] === -1) {
        str = "::ffff:";
        str += v4part;
        return str;
      }
      if (parts[5] === 0) {
        str = "::";
        if (v4part === "0.0.0.0") v4part = "";
        if (v4part === "0.0.0.1") v4part = "1";
        str += v4part;
        return str;
      }
    }
    for (word = 0; word < 8; word++) {
      if (parts[word] === 0) {
        if (word - lastzero > 1) {
          len = 0;
        }
        lastzero = word;
        len++;
      }
      if (len > longest) {
        longest = len;
        zstart = word - longest + 1;
      }
    }
    for (word = 0; word < 8; word++) {
      if (longest > 1) {
        if (parts[word] === 0 && word >= zstart && word < zstart + longest) {
          if (word === zstart) {
            str += ":";
            if (zstart === 0) str += ":";
          }
          continue;
        }
      }
      str += Number(_ntohs(parts[word] & 65535)).toString(16);
      str += word < 7 ? ":" : "";
    }
    return str;
  }
  function readSockaddr(sa, salen) {
    var family = HEAP16[sa >> 1];
    var port = _ntohs(HEAPU16[sa + 2 >> 1]);
    var addr;
    switch (family) {
      case 2:
        if (salen !== 16) {
          return { errno: 28 };
        }
        addr = HEAP32[sa + 4 >> 2];
        addr = inetNtop4(addr);
        break;
      case 10:
        if (salen !== 28) {
          return { errno: 28 };
        }
        addr = [HEAP32[sa + 8 >> 2], HEAP32[sa + 12 >> 2], HEAP32[sa + 16 >> 2], HEAP32[sa + 20 >> 2]];
        addr = inetNtop6(addr);
        break;
      default:
        return { errno: 5 };
    }
    return { family, addr, port };
  }
  function inetPton4(str) {
    var b = str.split(".");
    for (var i = 0; i < 4; i++) {
      var tmp = Number(b[i]);
      if (isNaN(tmp)) return null;
      b[i] = tmp;
    }
    return (b[0] | b[1] << 8 | b[2] << 16 | b[3] << 24) >>> 0;
  }
  function jstoi_q(str) {
    return parseInt(str);
  }
  function inetPton6(str) {
    var words;
    var w, offset, z;
    var valid6regx = /^((?=.*::)(?!.*::.+::)(::)?([\dA-F]{1,4}:(:|\b)|){5}|([\dA-F]{1,4}:){6})((([\dA-F]{1,4}((?!\3)::|:\b|$))|(?!\2\3)){2}|(((2[0-4]|1\d|[1-9])?\d|25[0-5])\.?\b){4})$/i;
    var parts = [];
    if (!valid6regx.test(str)) {
      return null;
    }
    if (str === "::") {
      return [0, 0, 0, 0, 0, 0, 0, 0];
    }
    if (str.startsWith("::")) {
      str = str.replace("::", "Z:");
    } else {
      str = str.replace("::", ":Z:");
    }
    if (str.indexOf(".") > 0) {
      str = str.replace(new RegExp("[.]", "g"), ":");
      words = str.split(":");
      words[words.length - 4] = jstoi_q(words[words.length - 4]) + jstoi_q(words[words.length - 3]) * 256;
      words[words.length - 3] = jstoi_q(words[words.length - 2]) + jstoi_q(words[words.length - 1]) * 256;
      words = words.slice(0, words.length - 2);
    } else {
      words = str.split(":");
    }
    offset = 0;
    z = 0;
    for (w = 0; w < words.length; w++) {
      if (typeof words[w] == "string") {
        if (words[w] === "Z") {
          for (z = 0; z < 8 - words.length + 1; z++) {
            parts[w + z] = 0;
          }
          offset = z - 1;
        } else {
          parts[w + offset] = _htons(parseInt(words[w], 16));
        }
      } else {
        parts[w + offset] = words[w];
      }
    }
    return [parts[1] << 16 | parts[0], parts[3] << 16 | parts[2], parts[5] << 16 | parts[4], parts[7] << 16 | parts[6]];
  }
  var DNS = { address_map: { id: 1, addrs: {}, names: {} }, lookup_name: function(name) {
    var res = inetPton4(name);
    if (res !== null) {
      return name;
    }
    res = inetPton6(name);
    if (res !== null) {
      return name;
    }
    var addr;
    if (DNS.address_map.addrs[name]) {
      addr = DNS.address_map.addrs[name];
    } else {
      var id = DNS.address_map.id++;
      assert(id < 65535, "exceeded max address mappings of 65535");
      addr = "240.29." + (id & 255) + "." + (id >> 8 & 255);
      DNS.address_map.names[addr] = name;
      DNS.address_map.addrs[name] = addr;
    }
    return addr;
  }, lookup_addr: function(addr) {
    if (DNS.address_map.names[addr]) {
      return DNS.address_map.names[addr];
    }
    return null;
  } };
  function getSocketAddress(addrp, addrlen, allowNull) {
    if (allowNull && addrp === 0) return null;
    var info = readSockaddr(addrp, addrlen);
    if (info.errno) throw new FS.ErrnoError(info.errno);
    info.addr = DNS.lookup_addr(info.addr) || info.addr;
    return info;
  }
  function ___syscall_bind(fd, addr, addrlen) {
    try {
      var sock = getSocketFromFD(fd);
      var info = getSocketAddress(addr, addrlen);
      sock.sock_ops.bind(sock, info.addr, info.port);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_chmod(path, mode) {
    try {
      path = SYSCALLS.getStr(path);
      FS.chmod(path, mode);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_connect(fd, addr, addrlen) {
    try {
      var sock = getSocketFromFD(fd);
      var info = getSocketAddress(addr, addrlen);
      sock.sock_ops.connect(sock, info.addr, info.port);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_fchmod(fd, mode) {
    try {
      FS.fchmod(fd, mode);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_fcntl64(fd, cmd, varargs) {
    SYSCALLS.varargs = varargs;
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      switch (cmd) {
        case 0: {
          var arg = SYSCALLS.get();
          if (arg < 0) {
            return -28;
          }
          var newStream;
          newStream = FS.open(stream.path, stream.flags, 0, arg);
          return newStream.fd;
        }
        case 1:
        case 2:
          return 0;
        case 3:
          return stream.flags;
        case 4: {
          var arg = SYSCALLS.get();
          stream.flags |= arg;
          return 0;
        }
        case 5: {
          var arg = SYSCALLS.get();
          var offset = 0;
          HEAP16[arg + offset >> 1] = 2;
          return 0;
        }
        case 6:
        case 7:
          return 0;
        case 16:
        case 8:
          return -28;
        case 9:
          setErrNo(28);
          return -1;
        default: {
          return -28;
        }
      }
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_fstat64(fd, buf) {
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      return SYSCALLS.doStat(FS.stat, stream.path, buf);
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_fstatat64(dirfd, path, buf, flags) {
    try {
      path = SYSCALLS.getStr(path);
      var nofollow = flags & 256;
      var allowEmpty = flags & 4096;
      flags = flags & ~4352;
      path = SYSCALLS.calculateAt(dirfd, path, allowEmpty);
      return SYSCALLS.doStat(nofollow ? FS.lstat : FS.stat, path, buf);
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_getcwd(buf, size) {
    try {
      if (size === 0) return -28;
      var cwd = FS.cwd();
      var cwdLengthInBytes = lengthBytesUTF8(cwd);
      if (size < cwdLengthInBytes + 1) return -68;
      stringToUTF8(cwd, buf, size);
      return buf;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function writeSockaddr(sa, family, addr, port, addrlen) {
    switch (family) {
      case 2:
        addr = inetPton4(addr);
        zeroMemory(sa, 16);
        if (addrlen) {
          HEAP32[addrlen >> 2] = 16;
        }
        HEAP16[sa >> 1] = family;
        HEAP32[sa + 4 >> 2] = addr;
        HEAP16[sa + 2 >> 1] = _htons(port);
        break;
      case 10:
        addr = inetPton6(addr);
        zeroMemory(sa, 28);
        if (addrlen) {
          HEAP32[addrlen >> 2] = 28;
        }
        HEAP32[sa >> 2] = family;
        HEAP32[sa + 8 >> 2] = addr[0];
        HEAP32[sa + 12 >> 2] = addr[1];
        HEAP32[sa + 16 >> 2] = addr[2];
        HEAP32[sa + 20 >> 2] = addr[3];
        HEAP16[sa + 2 >> 1] = _htons(port);
        break;
      default:
        return 5;
    }
    return 0;
  }
  function ___syscall_getsockname(fd, addr, addrlen) {
    try {
      var sock = getSocketFromFD(fd);
      var errno = writeSockaddr(addr, sock.family, DNS.lookup_name(sock.saddr || "0.0.0.0"), sock.sport, addrlen);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_getsockopt(fd, level, optname, optval, optlen) {
    try {
      var sock = getSocketFromFD(fd);
      if (level === 1) {
        if (optname === 4) {
          HEAP32[optval >> 2] = sock.error;
          HEAP32[optlen >> 2] = 4;
          sock.error = null;
          return 0;
        }
      }
      return -50;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_ioctl(fd, op, varargs) {
    SYSCALLS.varargs = varargs;
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      switch (op) {
        case 21509:
        case 21505: {
          if (!stream.tty) return -59;
          return 0;
        }
        case 21510:
        case 21511:
        case 21512:
        case 21506:
        case 21507:
        case 21508: {
          if (!stream.tty) return -59;
          return 0;
        }
        case 21519: {
          if (!stream.tty) return -59;
          var argp = SYSCALLS.get();
          HEAP32[argp >> 2] = 0;
          return 0;
        }
        case 21520: {
          if (!stream.tty) return -59;
          return -28;
        }
        case 21531: {
          var argp = SYSCALLS.get();
          return FS.ioctl(stream, op, argp);
        }
        case 21523: {
          if (!stream.tty) return -59;
          return 0;
        }
        case 21524: {
          if (!stream.tty) return -59;
          return 0;
        }
        default:
          abort("bad ioctl syscall " + op);
      }
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_lstat64(path, buf) {
    try {
      path = SYSCALLS.getStr(path);
      return SYSCALLS.doStat(FS.lstat, path, buf);
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_open(path, flags, varargs) {
    SYSCALLS.varargs = varargs;
    try {
      var pathname = SYSCALLS.getStr(path);
      var mode = varargs ? SYSCALLS.get() : 0;
      var stream = FS.open(pathname, flags, mode);
      return stream.fd;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  var PIPEFS = { BUCKET_BUFFER_SIZE: 8192, mount: function(mount) {
    return FS.createNode(null, "/", 16384 | 511, 0);
  }, createPipe: function() {
    var pipe = { buckets: [], refcnt: 2 };
    pipe.buckets.push({ buffer: new Uint8Array(PIPEFS.BUCKET_BUFFER_SIZE), offset: 0, roffset: 0 });
    var rName = PIPEFS.nextname();
    var wName = PIPEFS.nextname();
    var rNode = FS.createNode(PIPEFS.root, rName, 4096, 0);
    var wNode = FS.createNode(PIPEFS.root, wName, 4096, 0);
    rNode.pipe = pipe;
    wNode.pipe = pipe;
    var readableStream = FS.createStream({ path: rName, node: rNode, flags: 0, seekable: false, stream_ops: PIPEFS.stream_ops });
    rNode.stream = readableStream;
    var writableStream = FS.createStream({ path: wName, node: wNode, flags: 1, seekable: false, stream_ops: PIPEFS.stream_ops });
    wNode.stream = writableStream;
    return { readable_fd: readableStream.fd, writable_fd: writableStream.fd };
  }, stream_ops: { poll: function(stream) {
    var pipe = stream.node.pipe;
    if ((stream.flags & 2097155) === 1) {
      return 256 | 4;
    } else {
      if (pipe.buckets.length > 0) {
        for (var i = 0; i < pipe.buckets.length; i++) {
          var bucket = pipe.buckets[i];
          if (bucket.offset - bucket.roffset > 0) {
            return 64 | 1;
          }
        }
      }
    }
    return 0;
  }, ioctl: function(stream, request, varargs) {
    return 28;
  }, fsync: function(stream) {
    return 28;
  }, read: function(stream, buffer2, offset, length, position) {
    var pipe = stream.node.pipe;
    var currentLength = 0;
    for (var i = 0; i < pipe.buckets.length; i++) {
      var bucket = pipe.buckets[i];
      currentLength += bucket.offset - bucket.roffset;
    }
    assert(buffer2 instanceof ArrayBuffer || ArrayBuffer.isView(buffer2));
    var data = buffer2.subarray(offset, offset + length);
    if (length <= 0) {
      return 0;
    }
    if (currentLength == 0) {
      throw new FS.ErrnoError(6);
    }
    var toRead = Math.min(currentLength, length);
    var totalRead = toRead;
    var toRemove = 0;
    for (var i = 0; i < pipe.buckets.length; i++) {
      var currBucket = pipe.buckets[i];
      var bucketSize = currBucket.offset - currBucket.roffset;
      if (toRead <= bucketSize) {
        var tmpSlice = currBucket.buffer.subarray(currBucket.roffset, currBucket.offset);
        if (toRead < bucketSize) {
          tmpSlice = tmpSlice.subarray(0, toRead);
          currBucket.roffset += toRead;
        } else {
          toRemove++;
        }
        data.set(tmpSlice);
        break;
      } else {
        var tmpSlice = currBucket.buffer.subarray(currBucket.roffset, currBucket.offset);
        data.set(tmpSlice);
        data = data.subarray(tmpSlice.byteLength);
        toRead -= tmpSlice.byteLength;
        toRemove++;
      }
    }
    if (toRemove && toRemove == pipe.buckets.length) {
      toRemove--;
      pipe.buckets[toRemove].offset = 0;
      pipe.buckets[toRemove].roffset = 0;
    }
    pipe.buckets.splice(0, toRemove);
    return totalRead;
  }, write: function(stream, buffer2, offset, length, position) {
    var pipe = stream.node.pipe;
    assert(buffer2 instanceof ArrayBuffer || ArrayBuffer.isView(buffer2));
    var data = buffer2.subarray(offset, offset + length);
    var dataLen = data.byteLength;
    if (dataLen <= 0) {
      return 0;
    }
    var currBucket = null;
    if (pipe.buckets.length == 0) {
      currBucket = { buffer: new Uint8Array(PIPEFS.BUCKET_BUFFER_SIZE), offset: 0, roffset: 0 };
      pipe.buckets.push(currBucket);
    } else {
      currBucket = pipe.buckets[pipe.buckets.length - 1];
    }
    assert(currBucket.offset <= PIPEFS.BUCKET_BUFFER_SIZE);
    var freeBytesInCurrBuffer = PIPEFS.BUCKET_BUFFER_SIZE - currBucket.offset;
    if (freeBytesInCurrBuffer >= dataLen) {
      currBucket.buffer.set(data, currBucket.offset);
      currBucket.offset += dataLen;
      return dataLen;
    } else if (freeBytesInCurrBuffer > 0) {
      currBucket.buffer.set(data.subarray(0, freeBytesInCurrBuffer), currBucket.offset);
      currBucket.offset += freeBytesInCurrBuffer;
      data = data.subarray(freeBytesInCurrBuffer, data.byteLength);
    }
    var numBuckets = data.byteLength / PIPEFS.BUCKET_BUFFER_SIZE | 0;
    var remElements = data.byteLength % PIPEFS.BUCKET_BUFFER_SIZE;
    for (var i = 0; i < numBuckets; i++) {
      var newBucket = { buffer: new Uint8Array(PIPEFS.BUCKET_BUFFER_SIZE), offset: PIPEFS.BUCKET_BUFFER_SIZE, roffset: 0 };
      pipe.buckets.push(newBucket);
      newBucket.buffer.set(data.subarray(0, PIPEFS.BUCKET_BUFFER_SIZE));
      data = data.subarray(PIPEFS.BUCKET_BUFFER_SIZE, data.byteLength);
    }
    if (remElements > 0) {
      var newBucket = { buffer: new Uint8Array(PIPEFS.BUCKET_BUFFER_SIZE), offset: data.byteLength, roffset: 0 };
      pipe.buckets.push(newBucket);
      newBucket.buffer.set(data);
    }
    return dataLen;
  }, close: function(stream) {
    var pipe = stream.node.pipe;
    pipe.refcnt--;
    if (pipe.refcnt === 0) {
      pipe.buckets = null;
    }
  } }, nextname: function() {
    if (!PIPEFS.nextname.current) {
      PIPEFS.nextname.current = 0;
    }
    return "pipe[" + PIPEFS.nextname.current++ + "]";
  } };
  function ___syscall_pipe(fdPtr) {
    try {
      if (fdPtr == 0) {
        throw new FS.ErrnoError(21);
      }
      var res = PIPEFS.createPipe();
      HEAP32[fdPtr >> 2] = res.readable_fd;
      HEAP32[fdPtr + 4 >> 2] = res.writable_fd;
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_poll(fds, nfds, timeout) {
    try {
      var nonzero = 0;
      for (var i = 0; i < nfds; i++) {
        var pollfd = fds + 8 * i;
        var fd = HEAP32[pollfd >> 2];
        var events = HEAP16[pollfd + 4 >> 1];
        var mask = 32;
        var stream = FS.getStream(fd);
        if (stream) {
          mask = SYSCALLS.DEFAULT_POLLMASK;
          if (stream.stream_ops.poll) {
            mask = stream.stream_ops.poll(stream);
          }
        }
        mask &= events | 8 | 16;
        if (mask) nonzero++;
        HEAP16[pollfd + 6 >> 1] = mask;
      }
      return nonzero;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_readlink(path, buf, bufsize) {
    try {
      path = SYSCALLS.getStr(path);
      return SYSCALLS.doReadlink(path, buf, bufsize);
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_recvfrom(fd, buf, len, flags, addr, addrlen) {
    try {
      var sock = getSocketFromFD(fd);
      var msg = sock.sock_ops.recvmsg(sock, len);
      if (!msg) return 0;
      if (addr) {
        var errno = writeSockaddr(addr, sock.family, DNS.lookup_name(msg.addr), msg.port, addrlen);
      }
      HEAPU8.set(msg.buffer, buf);
      return msg.buffer.byteLength;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_rename(old_path, new_path) {
    try {
      old_path = SYSCALLS.getStr(old_path);
      new_path = SYSCALLS.getStr(new_path);
      FS.rename(old_path, new_path);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_sendto(fd, message, length, flags, addr, addr_len) {
    try {
      var sock = getSocketFromFD(fd);
      var dest = getSocketAddress(addr, addr_len, true);
      if (!dest) {
        return FS.write(sock.stream, HEAP8, message, length);
      } else {
        return sock.sock_ops.sendmsg(sock, HEAP8, message, length, dest.addr, dest.port);
      }
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_socket(domain, type, protocol) {
    try {
      var sock = SOCKFS.createSocket(domain, type, protocol);
      return sock.stream.fd;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_stat64(path, buf) {
    try {
      path = SYSCALLS.getStr(path);
      return SYSCALLS.doStat(FS.stat, path, buf);
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function ___syscall_unlink(path) {
    try {
      path = SYSCALLS.getStr(path);
      FS.unlink(path);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return -e.errno;
    }
  }
  function __emscripten_throw_longjmp() {
    throw Infinity;
  }
  function __gmtime_js(time, tmPtr) {
    var date = new Date(HEAP32[time >> 2] * 1e3);
    HEAP32[tmPtr >> 2] = date.getUTCSeconds();
    HEAP32[tmPtr + 4 >> 2] = date.getUTCMinutes();
    HEAP32[tmPtr + 8 >> 2] = date.getUTCHours();
    HEAP32[tmPtr + 12 >> 2] = date.getUTCDate();
    HEAP32[tmPtr + 16 >> 2] = date.getUTCMonth();
    HEAP32[tmPtr + 20 >> 2] = date.getUTCFullYear() - 1900;
    HEAP32[tmPtr + 24 >> 2] = date.getUTCDay();
    var start = Date.UTC(date.getUTCFullYear(), 0, 1, 0, 0, 0, 0);
    var yday = (date.getTime() - start) / (1e3 * 60 * 60 * 24) | 0;
    HEAP32[tmPtr + 28 >> 2] = yday;
  }
  function _tzset_impl(timezone, daylight, tzname) {
    var currentYear = (/* @__PURE__ */ new Date()).getFullYear();
    var winter = new Date(currentYear, 0, 1);
    var summer = new Date(currentYear, 6, 1);
    var winterOffset = winter.getTimezoneOffset();
    var summerOffset = summer.getTimezoneOffset();
    var stdTimezoneOffset = Math.max(winterOffset, summerOffset);
    HEAP32[timezone >> 2] = stdTimezoneOffset * 60;
    HEAP32[daylight >> 2] = Number(winterOffset != summerOffset);
    function extractZone(date) {
      var match = date.toTimeString().match(/\(([A-Za-z ]+)\)$/);
      return match ? match[1] : "GMT";
    }
    var winterName = extractZone(winter);
    var summerName = extractZone(summer);
    var winterNamePtr = allocateUTF8(winterName);
    var summerNamePtr = allocateUTF8(summerName);
    if (summerOffset < winterOffset) {
      HEAP32[tzname >> 2] = winterNamePtr;
      HEAP32[tzname + 4 >> 2] = summerNamePtr;
    } else {
      HEAP32[tzname >> 2] = summerNamePtr;
      HEAP32[tzname + 4 >> 2] = winterNamePtr;
    }
  }
  function __tzset_js(timezone, daylight, tzname) {
    if (__tzset_js.called) return;
    __tzset_js.called = true;
    _tzset_impl(timezone, daylight, tzname);
  }
  function _abort() {
    abort("");
  }
  function callUserCallback(func, synchronous) {
    if (runtimeExited || ABORT) {
      return;
    }
    if (synchronous) {
      func();
      return;
    }
    try {
      func();
    } catch (e) {
      handleException(e);
    }
  }
  function _alarm(seconds) {
    setTimeout(function() {
      callUserCallback(function() {
        _raise(14);
      });
    }, seconds * 1e3);
  }
  var _emscripten_get_now;
  _emscripten_get_now = () => performance.now();
  var _emscripten_get_now_is_monotonic = true;
  function _clock_gettime(clk_id, tp) {
    var now;
    if (clk_id === 0) {
      now = Date.now();
    } else if ((clk_id === 1 || clk_id === 4) && _emscripten_get_now_is_monotonic) {
      now = _emscripten_get_now();
    } else {
      setErrNo(28);
      return -1;
    }
    HEAP32[tp >> 2] = now / 1e3 | 0;
    HEAP32[tp + 4 >> 2] = now % 1e3 * 1e3 * 1e3 | 0;
    return 0;
  }
  function _emscripten_get_heap_max() {
    return 2147483648;
  }
  function emscripten_realloc_buffer(size) {
    try {
      wasmMemory.grow(size - buffer.byteLength + 65535 >>> 16);
      updateGlobalBufferAndViews(wasmMemory.buffer);
      return 1;
    } catch (e) {
    }
  }
  function _emscripten_resize_heap(requestedSize) {
    var oldSize = HEAPU8.length;
    requestedSize = requestedSize >>> 0;
    var maxHeapSize = _emscripten_get_heap_max();
    if (requestedSize > maxHeapSize) {
      return false;
    }
    let alignUp = (x, multiple) => x + (multiple - x % multiple) % multiple;
    for (var cutDown = 1; cutDown <= 4; cutDown *= 2) {
      var overGrownHeapSize = oldSize * (1 + 0.2 / cutDown);
      overGrownHeapSize = Math.min(overGrownHeapSize, requestedSize + 100663296);
      var newSize = Math.min(maxHeapSize, alignUp(Math.max(requestedSize, overGrownHeapSize), 65536));
      var replacement = emscripten_realloc_buffer(newSize);
      if (replacement) {
        return true;
      }
    }
    return false;
  }
  var ENV = {};
  function getExecutableName() {
    return thisProgram || "./this.program";
  }
  function getEnvStrings() {
    if (!getEnvStrings.strings) {
      var lang = (typeof navigator == "object" && navigator.languages && navigator.languages[0] || "C").replace("-", "_") + ".UTF-8";
      var env = { "USER": "web_user", "LOGNAME": "web_user", "PATH": "/", "PWD": "/", "HOME": "/home/web_user", "LANG": lang, "_": getExecutableName() };
      for (var x in ENV) {
        if (ENV[x] === void 0) delete env[x];
        else env[x] = ENV[x];
      }
      var strings = [];
      for (var x in env) {
        strings.push(x + "=" + env[x]);
      }
      getEnvStrings.strings = strings;
    }
    return getEnvStrings.strings;
  }
  function _environ_get(__environ, environ_buf) {
    var bufSize = 0;
    getEnvStrings().forEach(function(string, i) {
      var ptr = environ_buf + bufSize;
      HEAP32[__environ + i * 4 >> 2] = ptr;
      writeAsciiToMemory(string, ptr);
      bufSize += string.length + 1;
    });
    return 0;
  }
  function _environ_sizes_get(penviron_count, penviron_buf_size) {
    var strings = getEnvStrings();
    HEAP32[penviron_count >> 2] = strings.length;
    var bufSize = 0;
    strings.forEach(function(string) {
      bufSize += string.length + 1;
    });
    HEAP32[penviron_buf_size >> 2] = bufSize;
    return 0;
  }
  function _fd_close(fd) {
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      FS.close(stream);
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return e.errno;
    }
  }
  function _fd_fdstat_get(fd, pbuf) {
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      var type = stream.tty ? 2 : FS.isDir(stream.mode) ? 3 : FS.isLink(stream.mode) ? 7 : 4;
      HEAP8[pbuf >> 0] = type;
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return e.errno;
    }
  }
  function _fd_read(fd, iov, iovcnt, pnum) {
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      var num = SYSCALLS.doReadv(stream, iov, iovcnt);
      HEAP32[pnum >> 2] = num;
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return e.errno;
    }
  }
  function _fd_seek(fd, offset_low, offset_high, whence, newOffset) {
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      var HIGH_OFFSET = 4294967296;
      var offset = offset_high * HIGH_OFFSET + (offset_low >>> 0);
      var DOUBLE_LIMIT = 9007199254740992;
      if (offset <= -DOUBLE_LIMIT || offset >= DOUBLE_LIMIT) {
        return -61;
      }
      FS.llseek(stream, offset, whence);
      tempI64 = [stream.position >>> 0, (tempDouble = stream.position, +Math.abs(tempDouble) >= 1 ? tempDouble > 0 ? (Math.min(+Math.floor(tempDouble / 4294967296), 4294967295) | 0) >>> 0 : ~~+Math.ceil((tempDouble - +(~~tempDouble >>> 0)) / 4294967296) >>> 0 : 0)], HEAP32[newOffset >> 2] = tempI64[0], HEAP32[newOffset + 4 >> 2] = tempI64[1];
      if (stream.getdents && offset === 0 && whence === 0) stream.getdents = null;
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return e.errno;
    }
  }
  function _fd_write(fd, iov, iovcnt, pnum) {
    try {
      var stream = SYSCALLS.getStreamFromFD(fd);
      var num = SYSCALLS.doWritev(stream, iov, iovcnt);
      HEAP32[pnum >> 2] = num;
      return 0;
    } catch (e) {
      if (typeof FS == "undefined" || !(e instanceof FS.ErrnoError)) throw e;
      return e.errno;
    }
  }
  function _getTempRet0() {
    return getTempRet0();
  }
  function _getaddrinfo(node, service, hint, out2) {
    var addr = 0;
    var port = 0;
    var flags = 0;
    var family = 0;
    var type = 0;
    var proto = 0;
    var ai;
    function allocaddrinfo(family2, type2, proto2, canon, addr2, port2) {
      var sa, salen, ai2;
      var errno;
      salen = family2 === 10 ? 28 : 16;
      addr2 = family2 === 10 ? inetNtop6(addr2) : inetNtop4(addr2);
      sa = _malloc(salen);
      errno = writeSockaddr(sa, family2, addr2, port2);
      assert(!errno);
      ai2 = _malloc(32);
      HEAP32[ai2 + 4 >> 2] = family2;
      HEAP32[ai2 + 8 >> 2] = type2;
      HEAP32[ai2 + 12 >> 2] = proto2;
      HEAP32[ai2 + 24 >> 2] = canon;
      HEAP32[ai2 + 20 >> 2] = sa;
      if (family2 === 10) {
        HEAP32[ai2 + 16 >> 2] = 28;
      } else {
        HEAP32[ai2 + 16 >> 2] = 16;
      }
      HEAP32[ai2 + 28 >> 2] = 0;
      return ai2;
    }
    if (hint) {
      flags = HEAP32[hint >> 2];
      family = HEAP32[hint + 4 >> 2];
      type = HEAP32[hint + 8 >> 2];
      proto = HEAP32[hint + 12 >> 2];
    }
    if (type && !proto) {
      proto = type === 2 ? 17 : 6;
    }
    if (!type && proto) {
      type = proto === 17 ? 2 : 1;
    }
    if (proto === 0) {
      proto = 6;
    }
    if (type === 0) {
      type = 1;
    }
    if (!node && !service) {
      return -2;
    }
    if (flags & ~(1 | 2 | 4 | 1024 | 8 | 16 | 32)) {
      return -1;
    }
    if (hint !== 0 && HEAP32[hint >> 2] & 2 && !node) {
      return -1;
    }
    if (flags & 32) {
      return -2;
    }
    if (type !== 0 && type !== 1 && type !== 2) {
      return -7;
    }
    if (family !== 0 && family !== 2 && family !== 10) {
      return -6;
    }
    if (service) {
      service = UTF8ToString(service);
      port = parseInt(service, 10);
      if (isNaN(port)) {
        if (flags & 1024) {
          return -2;
        }
        return -8;
      }
    }
    if (!node) {
      if (family === 0) {
        family = 2;
      }
      if ((flags & 1) === 0) {
        if (family === 2) {
          addr = _htonl(2130706433);
        } else {
          addr = [0, 0, 0, 1];
        }
      }
      ai = allocaddrinfo(family, type, proto, null, addr, port);
      HEAP32[out2 >> 2] = ai;
      return 0;
    }
    node = UTF8ToString(node);
    addr = inetPton4(node);
    if (addr !== null) {
      if (family === 0 || family === 2) {
        family = 2;
      } else if (family === 10 && flags & 8) {
        addr = [0, 0, _htonl(65535), addr];
        family = 10;
      } else {
        return -2;
      }
    } else {
      addr = inetPton6(node);
      if (addr !== null) {
        if (family === 0 || family === 10) {
          family = 10;
        } else {
          return -2;
        }
      }
    }
    if (addr != null) {
      ai = allocaddrinfo(family, type, proto, node, addr, port);
      HEAP32[out2 >> 2] = ai;
      return 0;
    }
    if (flags & 4) {
      return -2;
    }
    node = DNS.lookup_name(node);
    addr = inetPton4(node);
    if (family === 0) {
      family = 2;
    } else if (family === 10) {
      addr = [0, 0, _htonl(65535), addr];
    }
    ai = allocaddrinfo(family, type, proto, null, addr, port);
    HEAP32[out2 >> 2] = ai;
    return 0;
  }
  function _getentropy(buffer2, size) {
    if (!_getentropy.randomDevice) {
      _getentropy.randomDevice = getRandomDevice();
    }
    for (var i = 0; i < size; i++) {
      HEAP8[buffer2 + i >> 0] = _getentropy.randomDevice();
    }
    return 0;
  }
  function _gettimeofday(ptr) {
    var now = Date.now();
    HEAP32[ptr >> 2] = now / 1e3 | 0;
    HEAP32[ptr + 4 >> 2] = now % 1e3 * 1e3 | 0;
    return 0;
  }
  function _setTempRet0(val) {
    setTempRet0(val);
  }
  function __isLeapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }
  function __arraySum(array, index) {
    var sum = 0;
    for (var i = 0; i <= index; sum += array[i++]) {
    }
    return sum;
  }
  var __MONTH_DAYS_LEAP = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var __MONTH_DAYS_REGULAR = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function __addDays(date, days) {
    var newDate = new Date(date.getTime());
    while (days > 0) {
      var leap = __isLeapYear(newDate.getFullYear());
      var currentMonth = newDate.getMonth();
      var daysInCurrentMonth = (leap ? __MONTH_DAYS_LEAP : __MONTH_DAYS_REGULAR)[currentMonth];
      if (days > daysInCurrentMonth - newDate.getDate()) {
        days -= daysInCurrentMonth - newDate.getDate() + 1;
        newDate.setDate(1);
        if (currentMonth < 11) {
          newDate.setMonth(currentMonth + 1);
        } else {
          newDate.setMonth(0);
          newDate.setFullYear(newDate.getFullYear() + 1);
        }
      } else {
        newDate.setDate(newDate.getDate() + days);
        return newDate;
      }
    }
    return newDate;
  }
  function _strftime(s, maxsize, format, tm) {
    var tm_zone = HEAP32[tm + 40 >> 2];
    var date = { tm_sec: HEAP32[tm >> 2], tm_min: HEAP32[tm + 4 >> 2], tm_hour: HEAP32[tm + 8 >> 2], tm_mday: HEAP32[tm + 12 >> 2], tm_mon: HEAP32[tm + 16 >> 2], tm_year: HEAP32[tm + 20 >> 2], tm_wday: HEAP32[tm + 24 >> 2], tm_yday: HEAP32[tm + 28 >> 2], tm_isdst: HEAP32[tm + 32 >> 2], tm_gmtoff: HEAP32[tm + 36 >> 2], tm_zone: tm_zone ? UTF8ToString(tm_zone) : "" };
    var pattern = UTF8ToString(format);
    var EXPANSION_RULES_1 = { "%c": "%a %b %d %H:%M:%S %Y", "%D": "%m/%d/%y", "%F": "%Y-%m-%d", "%h": "%b", "%r": "%I:%M:%S %p", "%R": "%H:%M", "%T": "%H:%M:%S", "%x": "%m/%d/%y", "%X": "%H:%M:%S", "%Ec": "%c", "%EC": "%C", "%Ex": "%m/%d/%y", "%EX": "%H:%M:%S", "%Ey": "%y", "%EY": "%Y", "%Od": "%d", "%Oe": "%e", "%OH": "%H", "%OI": "%I", "%Om": "%m", "%OM": "%M", "%OS": "%S", "%Ou": "%u", "%OU": "%U", "%OV": "%V", "%Ow": "%w", "%OW": "%W", "%Oy": "%y" };
    for (var rule in EXPANSION_RULES_1) {
      pattern = pattern.replace(new RegExp(rule, "g"), EXPANSION_RULES_1[rule]);
    }
    var WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    function leadingSomething(value, digits, character) {
      var str = typeof value == "number" ? value.toString() : value || "";
      while (str.length < digits) {
        str = character[0] + str;
      }
      return str;
    }
    function leadingNulls(value, digits) {
      return leadingSomething(value, digits, "0");
    }
    function compareByDay(date1, date2) {
      function sgn(value) {
        return value < 0 ? -1 : value > 0 ? 1 : 0;
      }
      var compare;
      if ((compare = sgn(date1.getFullYear() - date2.getFullYear())) === 0) {
        if ((compare = sgn(date1.getMonth() - date2.getMonth())) === 0) {
          compare = sgn(date1.getDate() - date2.getDate());
        }
      }
      return compare;
    }
    function getFirstWeekStartDate(janFourth) {
      switch (janFourth.getDay()) {
        case 0:
          return new Date(janFourth.getFullYear() - 1, 11, 29);
        case 1:
          return janFourth;
        case 2:
          return new Date(janFourth.getFullYear(), 0, 3);
        case 3:
          return new Date(janFourth.getFullYear(), 0, 2);
        case 4:
          return new Date(janFourth.getFullYear(), 0, 1);
        case 5:
          return new Date(janFourth.getFullYear() - 1, 11, 31);
        case 6:
          return new Date(janFourth.getFullYear() - 1, 11, 30);
      }
    }
    function getWeekBasedYear(date2) {
      var thisDate = __addDays(new Date(date2.tm_year + 1900, 0, 1), date2.tm_yday);
      var janFourthThisYear = new Date(thisDate.getFullYear(), 0, 4);
      var janFourthNextYear = new Date(thisDate.getFullYear() + 1, 0, 4);
      var firstWeekStartThisYear = getFirstWeekStartDate(janFourthThisYear);
      var firstWeekStartNextYear = getFirstWeekStartDate(janFourthNextYear);
      if (compareByDay(firstWeekStartThisYear, thisDate) <= 0) {
        if (compareByDay(firstWeekStartNextYear, thisDate) <= 0) {
          return thisDate.getFullYear() + 1;
        } else {
          return thisDate.getFullYear();
        }
      } else {
        return thisDate.getFullYear() - 1;
      }
    }
    var EXPANSION_RULES_2 = { "%a": function(date2) {
      return WEEKDAYS[date2.tm_wday].substring(0, 3);
    }, "%A": function(date2) {
      return WEEKDAYS[date2.tm_wday];
    }, "%b": function(date2) {
      return MONTHS[date2.tm_mon].substring(0, 3);
    }, "%B": function(date2) {
      return MONTHS[date2.tm_mon];
    }, "%C": function(date2) {
      var year = date2.tm_year + 1900;
      return leadingNulls(year / 100 | 0, 2);
    }, "%d": function(date2) {
      return leadingNulls(date2.tm_mday, 2);
    }, "%e": function(date2) {
      return leadingSomething(date2.tm_mday, 2, " ");
    }, "%g": function(date2) {
      return getWeekBasedYear(date2).toString().substring(2);
    }, "%G": function(date2) {
      return getWeekBasedYear(date2);
    }, "%H": function(date2) {
      return leadingNulls(date2.tm_hour, 2);
    }, "%I": function(date2) {
      var twelveHour = date2.tm_hour;
      if (twelveHour == 0) twelveHour = 12;
      else if (twelveHour > 12) twelveHour -= 12;
      return leadingNulls(twelveHour, 2);
    }, "%j": function(date2) {
      return leadingNulls(date2.tm_mday + __arraySum(__isLeapYear(date2.tm_year + 1900) ? __MONTH_DAYS_LEAP : __MONTH_DAYS_REGULAR, date2.tm_mon - 1), 3);
    }, "%m": function(date2) {
      return leadingNulls(date2.tm_mon + 1, 2);
    }, "%M": function(date2) {
      return leadingNulls(date2.tm_min, 2);
    }, "%n": function() {
      return "\n";
    }, "%p": function(date2) {
      if (date2.tm_hour >= 0 && date2.tm_hour < 12) {
        return "AM";
      } else {
        return "PM";
      }
    }, "%S": function(date2) {
      return leadingNulls(date2.tm_sec, 2);
    }, "%t": function() {
      return "	";
    }, "%u": function(date2) {
      return date2.tm_wday || 7;
    }, "%U": function(date2) {
      var janFirst = new Date(date2.tm_year + 1900, 0, 1);
      var firstSunday = janFirst.getDay() === 0 ? janFirst : __addDays(janFirst, 7 - janFirst.getDay());
      var endDate = new Date(date2.tm_year + 1900, date2.tm_mon, date2.tm_mday);
      if (compareByDay(firstSunday, endDate) < 0) {
        var februaryFirstUntilEndMonth = __arraySum(__isLeapYear(endDate.getFullYear()) ? __MONTH_DAYS_LEAP : __MONTH_DAYS_REGULAR, endDate.getMonth() - 1) - 31;
        var firstSundayUntilEndJanuary = 31 - firstSunday.getDate();
        var days = firstSundayUntilEndJanuary + februaryFirstUntilEndMonth + endDate.getDate();
        return leadingNulls(Math.ceil(days / 7), 2);
      }
      return compareByDay(firstSunday, janFirst) === 0 ? "01" : "00";
    }, "%V": function(date2) {
      var janFourthThisYear = new Date(date2.tm_year + 1900, 0, 4);
      var janFourthNextYear = new Date(date2.tm_year + 1901, 0, 4);
      var firstWeekStartThisYear = getFirstWeekStartDate(janFourthThisYear);
      var firstWeekStartNextYear = getFirstWeekStartDate(janFourthNextYear);
      var endDate = __addDays(new Date(date2.tm_year + 1900, 0, 1), date2.tm_yday);
      if (compareByDay(endDate, firstWeekStartThisYear) < 0) {
        return "53";
      }
      if (compareByDay(firstWeekStartNextYear, endDate) <= 0) {
        return "01";
      }
      var daysDifference;
      if (firstWeekStartThisYear.getFullYear() < date2.tm_year + 1900) {
        daysDifference = date2.tm_yday + 32 - firstWeekStartThisYear.getDate();
      } else {
        daysDifference = date2.tm_yday + 1 - firstWeekStartThisYear.getDate();
      }
      return leadingNulls(Math.ceil(daysDifference / 7), 2);
    }, "%w": function(date2) {
      return date2.tm_wday;
    }, "%W": function(date2) {
      var janFirst = new Date(date2.tm_year, 0, 1);
      var firstMonday = janFirst.getDay() === 1 ? janFirst : __addDays(janFirst, janFirst.getDay() === 0 ? 1 : 7 - janFirst.getDay() + 1);
      var endDate = new Date(date2.tm_year + 1900, date2.tm_mon, date2.tm_mday);
      if (compareByDay(firstMonday, endDate) < 0) {
        var februaryFirstUntilEndMonth = __arraySum(__isLeapYear(endDate.getFullYear()) ? __MONTH_DAYS_LEAP : __MONTH_DAYS_REGULAR, endDate.getMonth() - 1) - 31;
        var firstMondayUntilEndJanuary = 31 - firstMonday.getDate();
        var days = firstMondayUntilEndJanuary + februaryFirstUntilEndMonth + endDate.getDate();
        return leadingNulls(Math.ceil(days / 7), 2);
      }
      return compareByDay(firstMonday, janFirst) === 0 ? "01" : "00";
    }, "%y": function(date2) {
      return (date2.tm_year + 1900).toString().substring(2);
    }, "%Y": function(date2) {
      return date2.tm_year + 1900;
    }, "%z": function(date2) {
      var off = date2.tm_gmtoff;
      var ahead = off >= 0;
      off = Math.abs(off) / 60;
      off = off / 60 * 100 + off % 60;
      return (ahead ? "+" : "-") + String("0000" + off).slice(-4);
    }, "%Z": function(date2) {
      return date2.tm_zone;
    }, "%%": function() {
      return "%";
    } };
    pattern = pattern.replace(/%%/g, "\0\0");
    for (var rule in EXPANSION_RULES_2) {
      if (pattern.includes(rule)) {
        pattern = pattern.replace(new RegExp(rule, "g"), EXPANSION_RULES_2[rule](date));
      }
    }
    pattern = pattern.replace(/\0\0/g, "%");
    var bytes = intArrayFromString(pattern, false);
    if (bytes.length > maxsize) {
      return 0;
    }
    writeArrayToMemory(bytes, s);
    return bytes.length - 1;
  }
  function _time(ptr) {
    var ret = Date.now() / 1e3 | 0;
    if (ptr) {
      HEAP32[ptr >> 2] = ret;
    }
    return ret;
  }
  var FSNode = function(parent, name, mode, rdev) {
    if (!parent) {
      parent = this;
    }
    this.parent = parent;
    this.mount = parent.mount;
    this.mounted = null;
    this.id = FS.nextInode++;
    this.name = name;
    this.mode = mode;
    this.node_ops = {};
    this.stream_ops = {};
    this.rdev = rdev;
  };
  var readMode = 292 | 73;
  var writeMode = 146;
  Object.defineProperties(FSNode.prototype, { read: { get: function() {
    return (this.mode & readMode) === readMode;
  }, set: function(val) {
    val ? this.mode |= readMode : this.mode &= ~readMode;
  } }, write: { get: function() {
    return (this.mode & writeMode) === writeMode;
  }, set: function(val) {
    val ? this.mode |= writeMode : this.mode &= ~writeMode;
  } }, isFolder: { get: function() {
    return FS.isDir(this.mode);
  } }, isDevice: { get: function() {
    return FS.isChrdev(this.mode);
  } } });
  FS.FSNode = FSNode;
  FS.staticInit();
  function intArrayFromString(stringy, dontAddNull, length) {
    var len = length > 0 ? length : lengthBytesUTF8(stringy) + 1;
    var u8array = new Array(len);
    var numBytesWritten = stringToUTF8Array(stringy, u8array, 0, u8array.length);
    if (dontAddNull) u8array.length = numBytesWritten;
    return u8array;
  }
  var asmLibraryArg = { "b": ___assert_fail, "u": ___call_sighandler, "p": ___cxa_allocate_exception, "o": ___cxa_throw, "E": ___syscall__newselect, "A": ___syscall_bind, "Q": ___syscall_chmod, "z": ___syscall_connect, "R": ___syscall_fchmod, "f": ___syscall_fcntl64, "P": ___syscall_fstat64, "M": ___syscall_fstatat64, "G": ___syscall_getcwd, "y": ___syscall_getsockname, "x": ___syscall_getsockopt, "X": ___syscall_ioctl, "N": ___syscall_lstat64, "n": ___syscall_open, "J": ___syscall_pipe, "I": ___syscall_poll, "H": ___syscall_readlink, "w": ___syscall_recvfrom, "F": ___syscall_rename, "v": ___syscall_sendto, "m": ___syscall_socket, "O": ___syscall_stat64, "D": ___syscall_unlink, "B": __emscripten_throw_longjmp, "S": __gmtime_js, "T": __tzset_js, "a": _abort, "q": _alarm, "i": _clock_gettime, "j": _emscripten_resize_heap, "K": _environ_get, "L": _environ_sizes_get, "h": _fd_close, "C": _fd_fdstat_get, "W": _fd_read, "r": _fd_seek, "V": _fd_write, "e": _getTempRet0, "Z": _getaddrinfo, "Y": _getentropy, "l": _gettimeofday, "g": invoke_ii, "t": invoke_iiiiiijiii, "s": invoke_jiii, "k": invoke_viii, "d": _setTempRet0, "U": _strftime, "c": _time };
  if (wasmBinaryFile && isDataURI(wasmBinaryFile)) var asm = createWasm();
  else var asm = null;
  var ___wasm_call_ctors = Module["___wasm_call_ctors"] = function() {
    return (___wasm_call_ctors = Module["___wasm_call_ctors"] = Module["asm"]["$"]).apply(null, arguments);
  };
  var _get_cacert = Module["_get_cacert"] = function() {
    return (_get_cacert = Module["_get_cacert"] = Module["asm"]["aa"]).apply(null, arguments);
  };
  var _malloc = Module["_malloc"] = function() {
    return (_malloc = Module["_malloc"] = Module["asm"]["ba"]).apply(null, arguments);
  };
  var _init_curl = Module["_init_curl"] = function() {
    return (_init_curl = Module["_init_curl"] = Module["asm"]["ca"]).apply(null, arguments);
  };
  var _http_set_options = Module["_http_set_options"] = function() {
    return (_http_set_options = Module["_http_set_options"] = Module["asm"]["da"]).apply(null, arguments);
  };
  var _free = Module["_free"] = function() {
    return (_free = Module["_free"] = Module["asm"]["ea"]).apply(null, arguments);
  };
  var _http_set_cookie_jar = Module["_http_set_cookie_jar"] = function() {
    return (_http_set_cookie_jar = Module["_http_set_cookie_jar"] = Module["asm"]["fa"]).apply(null, arguments);
  };
  var _http_get_info = Module["_http_get_info"] = function() {
    return (_http_get_info = Module["_http_get_info"] = Module["asm"]["ga"]).apply(null, arguments);
  };
  var _create_request = Module["_create_request"] = function() {
    return (_create_request = Module["_create_request"] = Module["asm"]["ha"]).apply(null, arguments);
  };
  var _request_cleanup = Module["_request_cleanup"] = function() {
    return (_request_cleanup = Module["_request_cleanup"] = Module["asm"]["ia"]).apply(null, arguments);
  };
  var _request_get_error_detail = Module["_request_get_error_detail"] = function() {
    return (_request_get_error_detail = Module["_request_get_error_detail"] = Module["asm"]["ja"]).apply(null, arguments);
  };
  var _request_set_proxy = Module["_request_set_proxy"] = function() {
    return (_request_set_proxy = Module["_request_set_proxy"] = Module["asm"]["ka"]).apply(null, arguments);
  };
  var _session_create = Module["_session_create"] = function() {
    return (_session_create = Module["_session_create"] = Module["asm"]["la"]).apply(null, arguments);
  };
  var _session_perform = Module["_session_perform"] = function() {
    return (_session_perform = Module["_session_perform"] = Module["asm"]["ma"]).apply(null, arguments);
  };
  var _session_set_options = Module["_session_set_options"] = function() {
    return (_session_set_options = Module["_session_set_options"] = Module["asm"]["na"]).apply(null, arguments);
  };
  var _session_add_request = Module["_session_add_request"] = function() {
    return (_session_add_request = Module["_session_add_request"] = Module["asm"]["oa"]).apply(null, arguments);
  };
  var _session_get_timeout = Module["_session_get_timeout"] = function() {
    return (_session_get_timeout = Module["_session_get_timeout"] = Module["asm"]["pa"]).apply(null, arguments);
  };
  var _session_get_active = Module["_session_get_active"] = function() {
    return (_session_get_active = Module["_session_get_active"] = Module["asm"]["qa"]).apply(null, arguments);
  };
  var _session_remove_request = Module["_session_remove_request"] = function() {
    return (_session_remove_request = Module["_session_remove_request"] = Module["asm"]["ra"]).apply(null, arguments);
  };
  var _session_cleanup = Module["_session_cleanup"] = function() {
    return (_session_cleanup = Module["_session_cleanup"] = Module["asm"]["sa"]).apply(null, arguments);
  };
  var _recv_from_socket = Module["_recv_from_socket"] = function() {
    return (_recv_from_socket = Module["_recv_from_socket"] = Module["asm"]["ta"]).apply(null, arguments);
  };
  var _send_to_socket = Module["_send_to_socket"] = function() {
    return (_send_to_socket = Module["_send_to_socket"] = Module["asm"]["ua"]).apply(null, arguments);
  };
  var _tls_socket_set_options = Module["_tls_socket_set_options"] = function() {
    return (_tls_socket_set_options = Module["_tls_socket_set_options"] = Module["asm"]["va"]).apply(null, arguments);
  };
  var _get_version = Module["_get_version"] = function() {
    return (_get_version = Module["_get_version"] = Module["asm"]["wa"]).apply(null, arguments);
  };
  var _get_error_str = Module["_get_error_str"] = function() {
    return (_get_error_str = Module["_get_error_str"] = Module["asm"]["xa"]).apply(null, arguments);
  };
  var _recv_from_websocket = Module["_recv_from_websocket"] = function() {
    return (_recv_from_websocket = Module["_recv_from_websocket"] = Module["asm"]["ya"]).apply(null, arguments);
  };
  var _send_to_websocket = Module["_send_to_websocket"] = function() {
    return (_send_to_websocket = Module["_send_to_websocket"] = Module["asm"]["za"]).apply(null, arguments);
  };
  var _get_websocket_sent = Module["_get_websocket_sent"] = function() {
    return (_get_websocket_sent = Module["_get_websocket_sent"] = Module["asm"]["Aa"]).apply(null, arguments);
  };
  var _get_websocket_protocol = Module["_get_websocket_protocol"] = function() {
    return (_get_websocket_protocol = Module["_get_websocket_protocol"] = Module["asm"]["Ba"]).apply(null, arguments);
  };
  var _websocket_set_options = Module["_websocket_set_options"] = function() {
    return (_websocket_set_options = Module["_websocket_set_options"] = Module["asm"]["Ca"]).apply(null, arguments);
  };
  var _get_result_size = Module["_get_result_size"] = function() {
    return (_get_result_size = Module["_get_result_size"] = Module["asm"]["Da"]).apply(null, arguments);
  };
  var _get_result_buffer = Module["_get_result_buffer"] = function() {
    return (_get_result_buffer = Module["_get_result_buffer"] = Module["asm"]["Ea"]).apply(null, arguments);
  };
  var _get_result_code = Module["_get_result_code"] = function() {
    return (_get_result_code = Module["_get_result_code"] = Module["asm"]["Fa"]).apply(null, arguments);
  };
  var _get_result_closed = Module["_get_result_closed"] = function() {
    return (_get_result_closed = Module["_get_result_closed"] = Module["asm"]["Ga"]).apply(null, arguments);
  };
  var _get_result_bytes_left = Module["_get_result_bytes_left"] = function() {
    return (_get_result_bytes_left = Module["_get_result_bytes_left"] = Module["asm"]["Ha"]).apply(null, arguments);
  };
  var _get_result_is_text = Module["_get_result_is_text"] = function() {
    return (_get_result_is_text = Module["_get_result_is_text"] = Module["asm"]["Ia"]).apply(null, arguments);
  };
  var _get_result_flags = Module["_get_result_flags"] = function() {
    return (_get_result_flags = Module["_get_result_flags"] = Module["asm"]["Ja"]).apply(null, arguments);
  };
  var ___errno_location = Module["___errno_location"] = function() {
    return (___errno_location = Module["___errno_location"] = Module["asm"]["La"]).apply(null, arguments);
  };
  var _htons = Module["_htons"] = function() {
    return (_htons = Module["_htons"] = Module["asm"]["Ma"]).apply(null, arguments);
  };
  var _ntohs = Module["_ntohs"] = function() {
    return (_ntohs = Module["_ntohs"] = Module["asm"]["Na"]).apply(null, arguments);
  };
  var _htonl = Module["_htonl"] = function() {
    return (_htonl = Module["_htonl"] = Module["asm"]["Oa"]).apply(null, arguments);
  };
  var _raise = Module["_raise"] = function() {
    return (_raise = Module["_raise"] = Module["asm"]["Pa"]).apply(null, arguments);
  };
  var _setThrew = Module["_setThrew"] = function() {
    return (_setThrew = Module["_setThrew"] = Module["asm"]["Qa"]).apply(null, arguments);
  };
  var stackSave = Module["stackSave"] = function() {
    return (stackSave = Module["stackSave"] = Module["asm"]["Ra"]).apply(null, arguments);
  };
  var stackRestore = Module["stackRestore"] = function() {
    return (stackRestore = Module["stackRestore"] = Module["asm"]["Sa"]).apply(null, arguments);
  };
  var stackAlloc = Module["stackAlloc"] = function() {
    return (stackAlloc = Module["stackAlloc"] = Module["asm"]["Ta"]).apply(null, arguments);
  };
  var dynCall_iiiiiijiii = Module["dynCall_iiiiiijiii"] = function() {
    return (dynCall_iiiiiijiii = Module["dynCall_iiiiiijiii"] = Module["asm"]["Ua"]).apply(null, arguments);
  };
  var dynCall_jiii = Module["dynCall_jiii"] = function() {
    return (dynCall_jiii = Module["dynCall_jiii"] = Module["asm"]["Va"]).apply(null, arguments);
  };
  function invoke_viii(index, a1, a2, a3) {
    var sp = stackSave();
    try {
      getWasmTableEntry(index)(a1, a2, a3);
    } catch (e) {
      stackRestore(sp);
      if (e !== e + 0) throw e;
      _setThrew(1, 0);
    }
  }
  function invoke_ii(index, a1) {
    var sp = stackSave();
    try {
      return getWasmTableEntry(index)(a1);
    } catch (e) {
      stackRestore(sp);
      if (e !== e + 0) throw e;
      _setThrew(1, 0);
    }
  }
  function invoke_iiiiiijiii(index, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10) {
    var sp = stackSave();
    try {
      return dynCall_iiiiiijiii(index, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10);
    } catch (e) {
      stackRestore(sp);
      if (e !== e + 0) throw e;
      _setThrew(1, 0);
    }
  }
  function invoke_jiii(index, a1, a2, a3) {
    var sp = stackSave();
    try {
      return dynCall_jiii(index, a1, a2, a3);
    } catch (e) {
      stackRestore(sp);
      if (e !== e + 0) throw e;
      _setThrew(1, 0);
    }
  }
  Module["allocate"] = allocate;
  Module["addFunction"] = addFunction;
  Module["removeFunction"] = removeFunction;
  Module["ALLOC_NORMAL"] = ALLOC_NORMAL;
  var calledRun;
  function ExitStatus(status) {
    this.name = "ExitStatus";
    this.message = "Program terminated with exit(" + status + ")";
    this.status = status;
  }
  dependenciesFulfilled = function runCaller() {
    if (!calledRun) run();
    if (!calledRun) dependenciesFulfilled = runCaller;
  };
  function run(args) {
    args = args || arguments_;
    if (runDependencies > 0) {
      return;
    }
    preRun();
    if (runDependencies > 0) {
      return;
    }
    function doRun() {
      if (calledRun) return;
      calledRun = true;
      Module["calledRun"] = true;
      if (ABORT) return;
      initRuntime();
      if (Module["onRuntimeInitialized"]) Module["onRuntimeInitialized"]();
      postRun();
    }
    if (Module["setStatus"]) {
      Module["setStatus"]("Running...");
      setTimeout(function() {
        setTimeout(function() {
          Module["setStatus"]("");
        }, 1);
        doRun();
      }, 1);
    } else {
      doRun();
    }
  }
  Module["run"] = run;
  if (Module["preInit"]) {
    if (typeof Module["preInit"] == "function") Module["preInit"] = [Module["preInit"]];
    while (Module["preInit"].length > 0) {
      Module["preInit"].pop()();
    }
  }
  if (wasmBinaryFile && isDataURI(wasmBinaryFile)) run();
  const packet_types = {
    CONNECT: 1,
    DATA: 2,
    CONTINUE: 3,
    CLOSE: 4
  };
  const packet_names = [void 0, "CONNECT", "DATA", "CONTINUE", "CLOSE"];
  function uint_from_array(array) {
    if (array.length == 4) return new Uint32Array(array.buffer)[0];
    else if (array.length == 2) return new Uint16Array(array.buffer)[0];
    else if (array.length == 1) return array[0];
    else throw "invalid array length";
  }
  function array_from_uint(int, size) {
    let buffer2 = new ArrayBuffer(size);
    let view = new DataView(buffer2);
    if (size == 1) view.setUint8(0, int, true);
    else if (size == 2) view.setUint16(0, int, true);
    else if (size == 4) view.setUint32(0, int, true);
    else throw "invalid array length";
    return new Uint8Array(buffer2);
  }
  function concat_uint8array() {
    let total_length = 0;
    for (let array of arguments) {
      total_length += array.length;
    }
    let new_array = new Uint8Array(total_length);
    let index = 0;
    for (let array of arguments) {
      new_array.set(array, index);
      index += array.length;
    }
    return new_array;
  }
  function create_packet(packet_type, stream_id, payload) {
    let stream_id_array = array_from_uint(stream_id, 4);
    let packet_type_array = array_from_uint(packet_type, 1);
    let packet = concat_uint8array(packet_type_array, stream_id_array, payload);
    return packet;
  }
  const _motivos_de_fechamento = /* @__PURE__ */ new Map();
  function guardar_motivo(hostname, port, reason) {
    const chave = `${String(hostname).toLowerCase()}:${port}`;
    _motivos_de_fechamento.delete(chave);
    _motivos_de_fechamento.set(chave, { reason, at: Date.now() });
    if (_motivos_de_fechamento.size > 256) _motivos_de_fechamento.delete(_motivos_de_fechamento.keys().next().value);
  }
  function reason_of(hostname, port, since = 0) {
    const r = _motivos_de_fechamento.get(`${String(hostname).toLowerCase()}:${port}`);
    return r && r.at >= since ? r.reason : null;
  }
  class WispStream extends EventTarget {
    constructor(hostname, port, websocket, buffer_size, stream_id, connection, stream_type) {
      super();
      this.hostname = hostname;
      this.port = port;
      this.ws = websocket;
      this.buffer_size = buffer_size;
      this.stream_id = stream_id;
      this.connection = connection;
      this.stream_type = stream_type;
      this.send_buffer = [];
      this.open = true;
    }
    send(data) {
      if (this.buffer_size > 0 || !this.open || this.stream_type === 2) {
        let packet = create_packet(2, this.stream_id, data);
        this.ws.send(packet);
        this.buffer_size--;
      } else {
        this.send_buffer.push(data);
      }
    }
    //handle receiving a CONTINUE packet
    continue_received(buffer_size) {
      this.buffer_size = buffer_size;
      while (this.buffer_size > 0 && this.send_buffer.length > 0) {
        this.send(this.send_buffer.shift());
      }
    }
    //construct and send a CLOSE packet
    close(reason = 1) {
      if (!this.open) return;
      let payload = array_from_uint(reason, 1);
      let packet = create_packet(4, this.stream_id, payload);
      this.ws.send(packet);
      this.open = false;
      delete this.connection.active_streams[this.stream_id];
    }
  }
  class WispConnection extends EventTarget {
    constructor(wisp_url) {
      super();
      this.wisp_url = wisp_url;
      this.max_buffer_size = null;
      this.active_streams = {};
      this.connected = false;
      this.connecting = false;
      this.next_stream_id = 1;
      this.last_packet_at = 0;
      if (!this.wisp_url.endsWith("/")) {
        throw "wisp endpoints must end with a trailing forward slash";
      }
      this.connect_ws();
    }
    connect_ws() {
      this.ws = new WebSocket(this.wisp_url);
      this.ws.binaryType = "arraybuffer";
      this.connecting = true;
      this.ws.addEventListener("error", (event) => {
        this.on_ws_close();
        let error_event = new Event("error");
        this.dispatchEvent(error_event);
      });
      this.ws.addEventListener("close", () => {
        this.on_ws_close();
        let close_event = new CloseEvent("close");
        this.dispatchEvent(close_event);
      });
      this.ws.addEventListener("message", (event) => {
        this.on_ws_msg(event);
        if (this.connecting) {
          this.connected = true;
          this.connecting = false;
          let open_event = new Event("open");
          this.dispatchEvent(open_event);
        }
      });
    }
    close_stream(stream, reason) {
      if (reason !== 2 && !stream.received_data) guardar_motivo(stream.hostname, stream.port, reason);
      let close_event = new CloseEvent("close", { code: reason });
      stream.open = false;
      stream.dispatchEvent(close_event);
      delete this.active_streams[stream.stream_id];
    }
    on_ws_close() {
      this.connected = false;
      this.connecting = false;
      for (let stream_id of Object.keys(this.active_streams)) {
        this.close_stream(this.active_streams[stream_id], 144);
      }
    }
    create_stream(hostname, port, type = "tcp") {
      let stream_type = type === "udp" ? 2 : 1;
      let stream_id = this.next_stream_id;
      this.next_stream_id++;
      let stream = new WispStream(hostname, port, this.ws, this.max_buffer_size, stream_id, this, stream_type);
      stream.open = this.connected;
      let type_array = array_from_uint(stream_type, 1);
      let port_array = array_from_uint(port, 2);
      let host_array = new TextEncoder().encode(hostname);
      let payload = concat_uint8array(type_array, port_array, host_array);
      let packet = create_packet(1, stream_id, payload);
      this.active_streams[stream_id] = stream;
      this.ws.send(packet);
      return stream;
    }
    on_ws_msg(event) {
      let packet = new Uint8Array(event.data);
      if (packet.length < 5) {
        warn_msg(`wisp client warning: received a packet which is too short`);
        return;
      }
      this.last_packet_at = performance.now();
      let packet_type = packet[0];
      let stream_id = uint_from_array(packet.slice(1, 5));
      let payload = packet.slice(5);
      let stream = this.active_streams[stream_id];
      if (typeof stream === "undefined" && stream_id !== 0) {
        warn_msg(`wisp client warning: received a ${packet_names[packet_type]} packet for a stream which doesn't exist`);
        return;
      }
      if (packet_type === packet_types.DATA) {
        stream.received_data = true;
        let msg_event = new MessageEvent("message", { data: payload });
        stream.dispatchEvent(msg_event);
      } else if (packet_type === packet_types.CONTINUE && stream_id == 0) {
        this.max_buffer_size = uint_from_array(payload);
      } else if (packet_type === packet_types.CONTINUE) {
        stream.continue_received(uint_from_array(payload));
      } else if (packet_type === packet_types.CLOSE) {
        this.close_stream(stream, payload[0]);
      } else {
        warn_msg(`wisp client warning: receive an invalid packet of type ${packet_type}`);
      }
    }
  }
  const _wisp_connections = {};
  class WispWebSocket extends EventTarget {
    constructor(url, protocols) {
      super();
      this.url = url;
      this.protocols = protocols;
      this.binaryType = "blob";
      this.stream = null;
      this.event_listeners = {};
      this.connection = null;
      this.onopen = () => {
      };
      this.onerror = () => {
      };
      this.onmessage = () => {
      };
      this.onclose = () => {
      };
      this.CONNECTING = 0;
      this.OPEN = 1;
      this.CLOSING = 2;
      this.CLOSED = 3;
      let url_split = this.url.split("/");
      let wsproxy_path = url_split.pop().split(":");
      this.host = wsproxy_path[0];
      this.port = parseInt(wsproxy_path[1]);
      this.real_url = url_split.join("/") + "/";
      this.init_connection();
    }
    on_conn_close() {
      delete _wisp_connections[this.real_url];
    }
    init_connection() {
      this.connection = _wisp_connections[this.real_url];
      if (!this.connection) {
        this.connection = new WispConnection(this.real_url);
        this.connection.addEventListener("open", () => {
          this.init_stream();
        });
        this.connection.addEventListener("close", () => {
          this.on_conn_close();
        });
        this.connection.addEventListener("error", () => {
          this.on_conn_close();
        });
        _wisp_connections[this.real_url] = this.connection;
      } else if (!this.connection.connected) {
        this.connection.addEventListener("open", () => {
          this.init_stream();
        });
      } else {
        this.connection = _wisp_connections[this.real_url];
        this.init_stream();
      }
    }
    init_stream() {
      this.stream = this.connection.create_stream(this.host, this.port);
      this.stream.addEventListener("message", (event) => {
        let data;
        if (this.binaryType == "blob") {
          data = new Blob(event.data);
        } else if (this.binaryType == "arraybuffer") {
          data = event.data.buffer;
        } else {
          throw "invalid binaryType string";
        }
        let msg_event = new MessageEvent("message", { data });
        this.onmessage(msg_event);
        this.dispatchEvent(msg_event);
        acordar_o_curl();
      });
      this.stream.addEventListener("close", (event) => {
        let close_event = new CloseEvent("close", { code: event.code });
        this.onclose(close_event);
        this.dispatchEvent(close_event);
        acordar_o_curl();
      });
      let open_event = new Event("open");
      this.onopen(open_event);
      this.dispatchEvent(open_event);
      acordar_o_curl();
    }
    send(data) {
      let data_array;
      if (typeof data === "string") {
        data_array = new TextEncoder().encode(data);
      } else if (data instanceof Blob) {
        data.arrayBuffer().then((array_buffer) => {
          data_array = new Uint8Array(array_buffer);
          this.send(data_array);
        });
        return;
      } else if (data instanceof ArrayBuffer) {
        if (ArrayBuffer.isView(data) && data instanceof DataView) {
          data_array = new Uint8Array(data.buffer);
        } else {
          data_array = new Uint8Array(data);
        }
      } else if (ArrayBuffer.isView(data)) {
        data_array = Uint8Array.from(data);
      } else {
        throw "invalid data type";
      }
      if (!this.stream) {
        throw "websocket is not ready";
      }
      this.stream.send(data_array);
    }
    close() {
      this.stream.close(2);
    }
    get bufferedAmount() {
      let total = 0;
      for (let msg of this.stream.send_buffer) {
        total += msg.length;
      }
      return total;
    }
    get extensions() {
      return "";
    }
    get protocol() {
      return "binary";
    }
    get readyState() {
      if (this.connection && !this.connection.connected && !this.connection.connecting) {
        return this.CLOSED;
      }
      if (!this.connection || !this.connection.connected) {
        return this.CONNECTING;
      }
      if (this.stream.open) {
        return this.OPEN;
      }
      return this.CLOSED;
    }
  }
  function logger(type, text) {
    if (type === "log")
      console.log(text);
    else if (type === "warn")
      console.warn(text);
    else if (type === "error")
      console.error(text);
  }
  function log_msg(text) {
    logger("log", text);
  }
  function warn_msg(text) {
    logger("warn", text);
  }
  function error_msg(text) {
    logger("error", text);
  }
  class HeadersDict {
    constructor(obj) {
      for (let key in obj) {
        this[key] = obj[key];
      }
      return new Proxy(this, this);
    }
    get(target, prop) {
      let keys = Object.keys(this);
      for (let key of keys) {
        if (key.toLowerCase() === prop.toLowerCase()) {
          return this[key];
        }
      }
    }
    set(target, prop, value) {
      let keys = Object.keys(this);
      for (let key of keys) {
        if (key.toLowerCase() === prop.toLowerCase()) {
          this[key] = value;
        }
      }
      this[prop] = value;
      return true;
    }
  }
  function allocate_str(str) {
    return allocate(intArrayFromString(str), ALLOC_NORMAL);
  }
  function allocate_array(array) {
    return allocate(array, ALLOC_NORMAL);
  }
  function get_error_str(error_code) {
    let error_ptr = _get_error_str(error_code);
    return UTF8ToString(error_ptr);
  }
  function merge_arrays(arrays) {
    let total_len = arrays.reduce((acc, val) => acc + val.length, 0);
    let new_array = new Uint8Array(total_len);
    let offset = 0;
    for (let array of arrays) {
      new_array.set(array, offset);
      offset += array.length;
    }
    return new_array;
  }
  function data_to_array(data) {
    if (data instanceof Uint8Array) {
      return data;
    } else if (typeof data === "string") {
      return new TextEncoder().encode(data);
    } else if (data instanceof ArrayBuffer) {
      return new Uint8Array(data);
    } else if (ArrayBuffer.isView(data)) {
      return new Uint8Array(data.buffer);
    }
    throw new TypeError("invalid data type to be sent");
  }
  function c_func(target, args = []) {
    let str_pointers = [];
    for (let i = 0; i < args.length; i++) {
      let ptr = null;
      if (typeof args[i] === "string") {
        ptr = allocate_str(args[i]);
      }
      if (args[i] instanceof Uint8Array) {
        ptr = allocate_array(args[i]);
      }
      if (!ptr) continue;
      args[i] = ptr;
      str_pointers.push(ptr);
    }
    let ret = target(...args);
    for (let ptr of str_pointers) {
      _free(ptr);
    }
    return ret;
  }
  function c_func_str(target, args = []) {
    let ptr = c_func(target, args);
    let str = UTF8ToString(ptr);
    _free(ptr);
    return str;
  }
  function check_proxy(proxy) {
    if (typeof proxy === "string" || proxy instanceof String) {
      let protocol = new URL(proxy).protocol;
      if (!["socks5h:", "socks4a:", "http:"].includes(protocol)) {
        throw new TypeError("Only socks5h, socks4a, and http proxies are supported.");
      }
    }
  }
  const status_messages = {
    100: "Continue",
    101: "Switching Protocols",
    102: "Processing",
    103: "Early Hints",
    200: "OK",
    201: "Created",
    202: "Accepted",
    203: "Non-Authoritative Information",
    204: "No Content",
    205: "Reset Content",
    206: "Partial Content",
    207: "Multi-Status",
    208: "Already Reported",
    226: "IM Used",
    300: "Multiple Choices",
    301: "Moved Permanently",
    302: "Found",
    303: "See Other",
    304: "Not Modified",
    305: "Use Proxy",
    306: "Switch Proxy",
    307: "Temporary Redirect",
    308: "Permanent Redirect",
    400: "Bad Request",
    401: "Unauthorized",
    402: "Payment Required",
    403: "Forbidden",
    404: "Not Found",
    405: "Method Not Allowed",
    406: "Not Acceptable",
    407: "Proxy Authentication Required",
    408: "Request Timeout",
    409: "Conflict",
    410: "Gone",
    411: "Length Required",
    412: "Precondition Failed",
    413: "Payload Too Large",
    414: "URI Too Long",
    415: "Unsupported Media Type",
    416: "Range Not Satisfiable",
    417: "Expectation Failed",
    418: "I'm a teapot",
    421: "Misdirected Request",
    422: "Unprocessable Content",
    423: "Locked",
    424: "Failed Dependency",
    425: "Too Early",
    426: "Upgrade Required",
    428: "Precondition Required",
    429: "Too Many Requests",
    431: "Request Header Fields Too Large",
    451: "Unavailable For Legal Reasons",
    500: "Internal Server Error",
    501: "Not Implemented",
    502: "Bad Gateway",
    503: "Service Unavailable",
    504: "Gateway Timeout",
    505: "HTTP Version Not Supported",
    506: "Variant Also Negotiates",
    507: "Insufficient Storage",
    508: "Loop Detected",
    510: "Not Extended",
    511: "Network Authentication Required"
  };
  const copyright_notice = `libcurl.js is licensed under the GNU LGPL v3. You can find the license text and source code at the project's git repository: https://github.com/ading2210/libcurl.js

Several C libraries are used, and their licenses are listed below:
- libcurl: curl License (https://curl.se/docs/copyright.html)
- curl-impersonate: MIT License (https://github.com/lexiforest/curl-impersonate/blob/main/LICENSE)
- boringssl: Apache License 2.0 and ISC License (https://boringssl.googlesource.com/boringssl/+/HEAD/LICENSE)
- zstd: BSD License (https://github.com/facebook/zstd/blob/dev/LICENSE)
- cjson: MIT License (https://github.com/DaveGamble/cJSON/blob/master/LICENSE)
- zlib: zlib License (https://www.zlib.net/zlib_license.html)
- brotli: MIT License (https://github.com/google/brotli/blob/master/LICENSE)
- nghttp2: MIT License (https://github.com/nghttp2/nghttp2/blob/master/COPYING)
`;
  const rodadas_do_curl = /* @__PURE__ */ new Set();
  let aviso_do_curl = null;
  let aviso_pendente = false;
  function acordar_o_curl() {
    if (aviso_pendente || !rodadas_do_curl.size) return;
    if (!aviso_do_curl) {
      aviso_do_curl = new MessageChannel();
      aviso_do_curl.port1.onmessage = () => {
        aviso_pendente = false;
        for (let rodada of [...rodadas_do_curl]) rodada();
      };
    }
    aviso_pendente = true;
    aviso_do_curl.port2.postMessage(null);
  }
  function teto_da_rodada() {
    return api.transport === "wisp" ? 100 : 0;
  }
  class CurlSession {
    constructor(options = {}) {
      check_loaded(true);
      this.options = options;
      this.session_ptr = _session_create();
      this.active_requests = 0;
      this.event_loop = null;
      this.requests_list = [];
      this.to_remove = [];
      this.end_callback_ptr = Module.addFunction((request_id, error) => {
        this.end_callback(request_id, error);
      }, "vii");
      this.headers_callback_ptr = Module.addFunction((request_id, chunk_ptr, chunk_size) => {
        this.headers_callback(request_id, chunk_ptr, chunk_size);
      }, "viii");
      this.data_callback_ptr = Module.addFunction((request_id, chunk_ptr, chunk_size) => {
        this.data_callback(request_id, chunk_ptr, chunk_size);
      }, "viii");
      this.request_callbacks = {};
      this.last_request_id = 0;
    }
    assert_ready() {
      if (!this.session_ptr) {
        throw new Error("session has been removed");
      }
    }
    set_connections(connections_limit, cache_limit, host_conn_limit = 0) {
      this.assert_ready();
      _session_set_options(this.session_ptr, connections_limit, cache_limit, host_conn_limit);
    }
    end_callback(request_id, error) {
      this.active_requests--;
      this.request_callbacks[request_id].end(error);
      delete this.request_callbacks[request_id];
    }
    data_callback(request_id, chunk_ptr, chunk_size) {
      let data = Module.HEAPU8.subarray(chunk_ptr, chunk_ptr + chunk_size);
      let chunk = new Uint8Array(data);
      this.request_callbacks[request_id].data(chunk);
    }
    headers_callback(request_id, chunk_ptr, chunk_size) {
      let data = Module.HEAPU8.subarray(chunk_ptr, chunk_ptr + chunk_size);
      let chunk = new Uint8Array(data);
      this.request_callbacks[request_id].headers(chunk);
    }
    create_request(url, js_data_callback, js_end_callback, js_headers_callback) {
      this.assert_ready();
      let request_id = this.last_request_id++;
      this.request_callbacks[request_id] = {
        end: js_end_callback,
        data: js_data_callback,
        headers: js_headers_callback
      };
      let request_ptr = c_func(_create_request, [
        url,
        request_id,
        this.data_callback_ptr,
        this.end_callback_ptr,
        this.headers_callback_ptr
      ]);
      return request_ptr;
    }
    remove_request_now(request_ptr) {
      if (!this.session_ptr && this.requests_closed && this.requests_closed.has(request_ptr)) {
        return;
      }
      if (this.session_ptr) {
        _session_remove_request(this.session_ptr, request_ptr);
      }
      _request_cleanup(request_ptr);
      let request_index = this.requests_list.indexOf(request_ptr);
      if (request_index !== -1) {
        this.requests_list.splice(request_index, 1);
      }
    }
    //remove the request on the next iteration of the loop
    remove_request(request_ptr) {
      if (!this.session_ptr) {
        return;
      }
      setTimeout(() => {
        this.remove_request_now(request_ptr);
      }, 1);
    }
    start_request(request_ptr) {
      this.assert_ready();
      _session_add_request(this.session_ptr, request_ptr);
      _session_perform(this.session_ptr);
      this.active_requests++;
      this.requests_list.push(request_ptr);
      if (this.event_loop) {
        return;
      }
      this.rodada ??= () => this.event_loop_func();
      rodadas_do_curl.add(this.rodada);
      this.agendar_rodada();
    }
    agendar_rodada() {
      let espera = _session_get_timeout(this.session_ptr);
      let teto = teto_da_rodada();
      this.event_loop = setTimeout(this.rodada, espera < 0 ? teto : Math.min(espera, teto));
    }
    event_loop_func() {
      clearTimeout(this.event_loop);
      if (!this.session_ptr) return this.parar_rodadas();
      let libcurl_active = _session_get_active(this.session_ptr);
      if (libcurl_active || this.active_requests) {
        _session_perform(this.session_ptr);
        if (this.session_ptr) this.agendar_rodada();
        else this.parar_rodadas();
      } else {
        this.parar_rodadas();
      }
    }
    parar_rodadas() {
      clearTimeout(this.event_loop);
      this.event_loop = null;
      rodadas_do_curl.delete(this.rodada);
    }
    close_now() {
      this.requests_closed = new Set(this.requests_list);
      for (let request_ptr of [...this.requests_list]) {
        this.remove_request_now(request_ptr);
      }
      this.parar_rodadas();
      _session_cleanup(this.session_ptr);
      this.session_ptr = null;
      Module.removeFunction(this.end_callback_ptr);
      Module.removeFunction(this.headers_callback_ptr);
      Module.removeFunction(this.data_callback_ptr);
    }
    close() {
      this.assert_ready();
      setTimeout(() => {
        this.close_now();
      }, 1);
    }
    //wrap request callbacks using a readable stream and return the new callbacks
    stream_response(url, headers_callback, end_callback, abort_signal) {
      let stream_controller;
      let aborted = false;
      let headers_received = false;
      let stream = new ReadableStream({
        start(controller) {
          stream_controller = controller;
        }
      });
      if (abort_signal instanceof AbortSignal) {
        abort_signal.addEventListener("abort", () => {
          if (aborted) return;
          aborted = true;
          if (headers_received) {
            stream_controller.error("The operation was aborted.");
          }
          real_end_callback(-1);
        });
      }
      let real_data_callback = (new_data) => {
        if (!headers_received) {
          headers_received = true;
          headers_callback(stream);
        }
        try {
          stream_controller.enqueue(new_data);
        } catch (e) {
          if (aborted) return;
          aborted = true;
          if (e instanceof TypeError) {
            end_callback(-1);
          } else {
            throw e;
          }
        }
      };
      let real_end_callback = (error) => {
        if (!headers_received && error === 0) {
          headers_received = true;
          headers_callback(stream);
        }
        try {
          if (error > 0 && headers_received) {
            stream_controller.error(new TypeError(`Request failed with error code ${error}: ${get_error_str(error)}`));
          } else {
            stream_controller.close();
          }
        } catch {
        }
        end_callback(error);
      };
      return this.create_request(url, real_data_callback, real_end_callback, () => {
      });
    }
  }
  class HTTPSession extends CurlSession {
    constructor(options = {}) {
      super();
      this.options = options;
      this.base_url = void 0;
      this.set_connections(50, 40, 6);
      this.import_cookies();
    }
    import_cookies() {
      if (this.options.enable_cookies) {
        this.cookie_filename = `/cookies_${Math.random()}.txt`;
        if (this.options.cookie_jar) {
          FS.writeFile(this.cookie_filename, this.options.cookie_jar);
        }
      }
    }
    export_cookies() {
      if (!this.cookie_filename) return "";
      try {
        return FS.readFile(this.cookie_filename, { encoding: "utf8" });
      } catch (e) {
        if (e.errno === 44) return "";
        throw e;
      }
    }
    close() {
      if (this.cookie_filename) {
        try {
          FS.unlink(this.cookie_filename);
        } catch (e) {
        }
      }
      super.close();
    }
    request_async(url, params, body) {
      return new Promise((resolve, reject) => {
        let http_handle = null;
        let body_ptr = null;
        let headers_callback = (stream) => {
          let response_json = c_func_str(_http_get_info, [http_handle]);
          let response = this.constructor.create_response(stream, JSON.parse(response_json));
          if (params.redirect === "error" && response.status >= 300 && response.status < 400) {
            finish_callback(-2);
            return;
          }
          resolve(response);
        };
        let finish_callback = (error) => {
          if (body_ptr != null) {
            _free(body_ptr);
            body_ptr = null;
          }
          if (http_handle == null) {
            return;
          }
          if (error > 0) {
            let detalhe = "";
            try {
              detalhe = UTF8ToString(_request_get_error_detail(http_handle));
            } catch (e) {
            }
            const frase = `Request failed with error code ${error}: ${get_error_str(error)}` + (detalhe ? ` (${detalhe})` : "");
            if (globalThis.__VSSH_WISP_VERBOSE)
              error_msg(`Request "${url}": ${frase}`);
            reject(new TypeError(frase));
          } else if (error === -1) {
            reject(new DOMException("The operation was aborted."));
          } else if (error === -2) {
            reject(new TypeError("Request failed because redirects were disallowed."));
          }
          this.remove_request(http_handle);
          http_handle = null;
        };
        body_ptr = body ? allocate_array(body) : null;
        let body_length = body ? body.length : 0;
        let params_json = JSON.stringify(params);
        http_handle = this.stream_response(url, headers_callback, finish_callback, params.signal);
        c_func(_http_set_options, [http_handle, params_json, body_ptr, body_length]);
        if (this.cookie_filename && params.credentials !== "omit") {
          c_func(_http_set_cookie_jar, [http_handle, this.cookie_filename]);
        }
        if (params.proxy) {
          c_func_str(_request_set_proxy, [http_handle, params.proxy]);
        }
        this.start_request(http_handle);
      });
    }
    async fetch(resource, params_old = {}) {
      let url = resource;
      let params = Object.fromEntries(Object.entries(params_old));
      if (resource instanceof Request) {
        url = resource.url;
        params.headers = params.headers || Object.fromEntries(resource.headers);
        params.method = params.method || resource.method;
        let resource_body = await resource.arrayBuffer();
        if (resource_body.byteLength !== 0)
          params.body = resource_body;
      } else if (typeof url === "string" || url instanceof String) {
        url = new URL(url, this.base_url).href;
      } else if (url instanceof URL) {
        url = url.href;
      } else {
        url = "" + url;
      }
      if (this.options && this.options.proxy) {
        params.proxy = this.options.proxy;
      }
      if (this.options && this.options.insecure) {
        params.insecure = this.options.insecure;
      }
      check_proxy(params.proxy);
      let body = await this.constructor.create_options(params);
      return await this.request_async(url, params, body);
    }
    static create_response(response_data, response_info) {
      response_info.ok = response_info.status >= 200 && response_info.status < 300;
      response_info.statusText = status_messages[response_info.status] || "";
      if ([204, 205, 304].includes(response_info.status)) {
        response_data = null;
      }
      let status_valid = response_info.status >= 200 && response_info.status <= 599;
      let response_obj = new Response(response_data, status_valid ? response_info : { headers: response_info.headers });
      for (let key in response_info) {
        if (key == "headers") continue;
        Object.defineProperty(response_obj, key, {
          writable: false,
          value: response_info[key]
        });
      }
      Object.defineProperty(response_obj, "headers", {
        writable: false,
        value: new Headers()
      });
      Object.defineProperty(response_obj, "raw_headers", {
        writable: false,
        value: response_info.headers
      });
      for (let [header_name, header_value] of response_info.headers) {
        response_obj.headers.append(header_name, header_value);
      }
      let response_proto = Object.getPrototypeOf(response_obj);
      response_obj.blob = async () => {
        let blob = await response_proto.blob.call(response_obj);
        let mime_type = blob.type.split(";")[0].trim();
        Object.defineProperty(blob, "type", {
          value: mime_type
        });
        return blob;
      };
      return response_obj;
    }
    static async create_options(params) {
      let body = null;
      if (params.body instanceof ReadableStream) {
        params.duplex = "half";
      }
      let request_obj = new Request("http://127.0.0.1/", params);
      let array_buffer = await request_obj.arrayBuffer();
      if (array_buffer.byteLength > 0) {
        body = new Uint8Array(array_buffer);
      }
      let headers = params.headers || {};
      if (headers instanceof Headers) {
        headers = Object.fromEntries(headers);
      }
      params.headers = new HeadersDict(headers);
      if (params.referrer) {
        params.headers["Referer"] = params.referrer;
      }
      if (!params.headers["User-Agent"]) {
        params.headers["User-Agent"] = navigator.userAgent;
      }
      if (body && !params.headers["Content-Type"]) {
        params.headers["Content-Type"] = request_obj.headers.get("Content-Type") || "";
      }
      if (!body && /^(POST|PUT)$/i.test(params.method || "")) {
        params.headers["Content-Length"] = "0";
      }
      return body;
    }
  }
  const ws_flags = { TEXT: 1, BINARY: 2, CONT: 4, CLOSE: 8, PING: 16, PONG: 64 };
  const PRAZO_DO_FECHAMENTO = 3e3;
  class CurlWebSocket extends CurlSession {
    constructor(url, protocols = [], options = {}) {
      if (!url.startsWith("wss://") && !url.startsWith("ws://")) {
        throw new SyntaxError("invalid url");
      }
      super();
      this.url = url;
      this.protocols = protocols;
      this.options = options;
      this.onopen = () => {
      };
      this.onerror = () => {
      };
      this.onmessage = () => {
      };
      this.onclose = () => {
      };
      this.connected = false;
      this.ended = false;
      this.closing = null;
      this.recv_timer = null;
      this.recv_round = null;
      this.http_handle = null;
      this.recv_buffer = [];
      this.close_payload = [];
      this.send_queue = [];
      this.protocol = "";
      try {
        check_proxy(this.options.proxy);
        this.set_connections(1, 0);
        this.connect();
      } catch (e) {
        this.end(1006, "", true);
        throw e;
      }
    }
    connect() {
      let data_callback = () => {
      };
      let headers_callback = () => {
      };
      let finish_callback = (error) => {
        if (this.ended) return;
        if (error === 0) {
          this.connected = true;
          let protocol_ptr = _get_websocket_protocol(this.http_handle);
          this.protocol = protocol_ptr ? UTF8ToString(protocol_ptr) : "";
          this.recv_round = () => this.drain();
          rodadas_do_curl.add(this.recv_round);
          this.onopen();
          acordar_o_curl();
        } else {
          error_msg(`Websocket "${this.url}" encountered error code ${error}: ${get_error_str(error)}`);
          this.end(1006, "", true);
        }
      };
      let request_options = {
        headers: this.options.headers || {}
      };
      if (typeof this.protocols === "string")
        this.protocols = [this.protocols];
      if (this.protocols && this.protocols.length) {
        request_options.headers["Sec-Websocket-Protocol"] = this.protocols.join(", ");
      }
      if (this.options.verbose) {
        request_options._libcurl_verbose = 1;
      }
      if (this.options.insecure) {
        request_options.insecure = true;
      }
      if (this.options.impersonate) {
        request_options._vssh_impersonate = this.options.impersonate;
      }
      this.http_handle = this.create_request(this.url, data_callback, finish_callback, headers_callback);
      c_func(_http_set_options, [this.http_handle, JSON.stringify(request_options), null, 0]);
      _websocket_set_options(this.http_handle);
      if (this.options.proxy) {
        c_func_str(_request_set_proxy, [this.http_handle, this.options.proxy]);
      }
      this.start_request(this.http_handle);
    }
    //vssh fork: lê tudo o que já chegou. Um quadro por volta deixaria uma rajada de mensagens na fila,
    //e a leitura só volta quando a rede avisa.
    drain() {
      clearTimeout(this.recv_timer);
      while (!this.ended && this.recv()) {
      }
      if (this.ended) return;
      this.flush();
      this.recv_timer = setTimeout(this.recv_round, teto_da_rodada());
    }
    //lê um pedaço de quadro, e diz se vale ler outro
    recv() {
      let buffer_size = 64 * 1024;
      let result_ptr = _recv_from_websocket(this.http_handle, buffer_size);
      let data_ptr = _get_result_buffer(result_ptr);
      let result_code = _get_result_code(result_ptr);
      let flags = _get_result_flags(result_ptr);
      let bytes_left = _get_result_bytes_left(result_ptr);
      let data = null;
      if (result_code === 0) {
        data = Module.HEAPU8.slice(data_ptr, data_ptr + _get_result_size(result_ptr));
      }
      _free(data_ptr);
      _free(result_ptr);
      if (result_code === 81) return false;
      if (result_code !== 0) {
        if (this.closing) this.end(this.closing.code, this.closing.reason);
        else {
          error_msg(`Websocket "${this.url}" encountered error code ${result_code}: ${get_error_str(result_code)}`);
          this.end(1006, "", true);
        }
        return false;
      }
      if (flags & ws_flags.CLOSE) {
        this.close_payload.push(data);
        if (!bytes_left) this.closed_by_server(merge_arrays(this.close_payload));
        return true;
      }
      if (flags & (ws_flags.PING | ws_flags.PONG)) return true;
      this.recv_buffer.push(data);
      if (!bytes_left && !(flags & ws_flags.CONT)) {
        let full_data = this.recv_buffer.length === 1 ? data : merge_arrays(this.recv_buffer);
        this.recv_buffer = [];
        if (!this.closing)
          this.onmessage(flags & ws_flags.TEXT ? new TextDecoder().decode(full_data) : full_data);
      }
      return true;
    }
    //o quadro de fechamento do servidor: o código em dois bytes e a frase
    closed_by_server(payload) {
      let code = payload.length >= 2 ? payload[0] << 8 | payload[1] : 1005;
      let reason = payload.length > 2 ? new TextDecoder().decode(payload.subarray(2)) : "";
      if (!this.closing) this.queue(payload.slice(0, 2), ws_flags.CLOSE);
      this.end(code, reason);
    }
    //the connection is over; `failed` means that it never opened, or that it broke
    end(code, reason, failed = false) {
      if (this.ended) return;
      this.ended = true;
      this.connected = false;
      clearTimeout(this.recv_timer);
      clearTimeout(this.close_timer);
      rodadas_do_curl.delete(this.recv_round);
      this.send_queue = [];
      if (this.session_ptr) super.close();
      if (failed) this.onerror();
      this.onclose(code, reason, !failed);
    }
    send(data) {
      if (!this.connected || this.closing) return;
      let is_text = typeof data === "string";
      this.queue(is_text ? new TextEncoder().encode(data) : data, is_text ? ws_flags.TEXT : ws_flags.BINARY);
    }
    queue(data, flags) {
      this.send_queue.push({ data, flags, offset: 0 });
      this.flush();
    }
    //vssh fork: manda a fila na ordem. O que a conexão não aceita agora fica para a próxima rodada, e
    //ignorar a recusa cortaria um quadro no meio.
    flush() {
      while (this.send_queue.length) {
        let next = this.send_queue[0];
        let rest = next.offset ? next.data.subarray(next.offset) : next.data;
        let data_ptr = allocate_array(rest);
        let result_code = _send_to_websocket(this.http_handle, data_ptr, rest.length, next.flags);
        _free(data_ptr);
        next.offset += _get_websocket_sent();
        if (result_code === 81) return;
        this.send_queue.shift();
      }
    }
    get bufferedAmount() {
      let total = 0;
      for (let { data, offset } of this.send_queue) total += data.length - offset;
      return total;
    }
    close(code = 1e3, reason = "") {
      if (this.ended || this.closing) return;
      if (!this.connected) {
        this.end(1006, "", true);
        return;
      }
      this.closing = { code, reason };
      this.queue(merge_arrays([
        new Uint8Array([code >> 8, code & 255]),
        new TextEncoder().encode(reason)
      ]), ws_flags.CLOSE);
      this.close_timer = setTimeout(() => this.end(code, reason), PRAZO_DO_FECHAMENTO);
    }
  }
  class FakeWebSocket extends EventTarget {
    constructor(url, protocols = [], options = {}) {
      super();
      this.url = url;
      this.protocols = protocols;
      this.options = options;
      this.binaryType = "blob";
      this.onopen = () => {
      };
      this.onerror = () => {
      };
      this.onmessage = () => {
      };
      this.onclose = () => {
      };
      this.CONNECTING = 0;
      this.OPEN = 1;
      this.CLOSING = 2;
      this.CLOSED = 3;
      this.status = this.CONNECTING;
      this.socket = null;
      this.connect();
    }
    connect() {
      this.socket = new CurlWebSocket(this.url, this.protocols, this.options);
      this.socket.onopen = () => {
        this.status = this.OPEN;
        let open_event = new Event("open");
        this.onopen(open_event);
        this.dispatchEvent(open_event);
      };
      this.socket.onclose = (code, reason, wasClean) => {
        this.status = this.CLOSED;
        let close_event = new CloseEvent("close", { code, reason, wasClean });
        this.dispatchEvent(close_event);
        this.onclose(close_event);
      };
      this.socket.onerror = () => {
        this.status = this.CLOSED;
        let error_event = new Event("error");
        this.dispatchEvent(error_event);
        this.onerror(error_event);
      };
      this.socket.onmessage = (data) => {
        let converted;
        if (typeof data === "string") {
          converted = data;
        } else {
          if (this.binaryType == "blob") {
            converted = new Blob([data]);
          } else if (this.binaryType == "arraybuffer") {
            converted = data.buffer;
          } else {
            throw new TypeError("invalid binaryType string");
          }
        }
        let msg_event = new MessageEvent("message", { data: converted });
        this.onmessage(msg_event);
        this.dispatchEvent(msg_event);
      };
    }
    send(data) {
      if (this.status === this.CONNECTING) {
        throw new DOMException("websocket not ready yet");
      }
      if (this.status !== this.OPEN) {
        return;
      }
      if (data instanceof Blob) {
        (async () => {
          let array_buffer = await data.arrayBuffer();
          this.socket.send(new Uint8Array(array_buffer));
        })();
      } else if (typeof data === "string") {
        this.socket.send(data);
      } else {
        this.socket.send(data_to_array(data));
      }
    }
    close(code, reason) {
      if (this.status === this.CLOSING || this.status === this.CLOSED) return;
      this.status = this.CLOSING;
      this.socket.close(code, reason);
    }
    get readyState() {
      return this.status;
    }
    get bufferedAmount() {
      return this.socket.bufferedAmount;
    }
    get protocol() {
      return this.socket.protocol;
    }
    get extensions() {
      return "";
    }
  }
  class TLSSocket extends CurlSession {
    constructor(hostname, port, options = {}) {
      super();
      this.hostname = hostname;
      this.port = port;
      this.url = `https://${hostname}:${port}`;
      this.options = options;
      this.onopen = () => {
      };
      this.onerror = () => {
      };
      this.onmessage = () => {
      };
      this.onclose = () => {
      };
      this.connected = false;
      this.recv_loop = null;
      try {
        check_proxy(this.options.proxy);
        this.set_connections(1, 0);
        this.connect();
      } catch (e) {
        this.cleanup(true);
        throw e;
      }
    }
    connect() {
      let data_callback = () => {
      };
      let headers_callback = () => {
      };
      let finish_callback = (error) => {
        if (error === 0) {
          this.connected = true;
          this.recv_loop = setInterval(() => {
            let data = this.recv();
            if (data != null) this.onmessage(data);
          }, 0);
          this.onopen();
        } else {
          this.cleanup(error);
        }
      };
      this.http_handle = this.create_request(this.url, data_callback, finish_callback, headers_callback);
      _tls_socket_set_options(this.http_handle, +this.options.verbose);
      if (this.options.proxy) {
        c_func_str(_request_set_proxy, [this.http_handle, this.options.proxy]);
      }
      this.start_request(this.http_handle);
    }
    recv() {
      let buffer_size = 64 * 1024;
      let result_ptr = _recv_from_socket(this.http_handle, buffer_size);
      let data_ptr = _get_result_buffer(result_ptr);
      let result_code = _get_result_code(result_ptr);
      let result_closed = _get_result_closed(result_ptr);
      if (result_code === 0 && !result_closed) {
        let data_size = _get_result_size(result_ptr);
        let data_heap = Module.HEAPU8.subarray(data_ptr, data_ptr + data_size);
        let data = new Uint8Array(data_heap);
        this.onmessage(data);
      } else if (result_code === 0 && result_closed) {
        this.cleanup();
      } else if (result_code != 81) {
        this.cleanup(result_code);
      }
      _free(data_ptr);
      _free(result_ptr);
    }
    send(data_array) {
      if (!this.connected) return;
      let data_ptr = allocate_array(data_array);
      let data_len = data_array.length;
      _send_to_socket(this.http_handle, data_ptr, data_len);
      _free(data_ptr);
    }
    cleanup(error = false) {
      if (this.http_handle) {
        this.remove_request(this.http_handle);
        this.http_handle = null;
        super.close();
      } else return;
      clearInterval(this.recv_loop);
      this.connected = false;
      if (error) {
        this.onerror(error);
      } else {
        this.onclose();
      }
    }
    close() {
      this.cleanup();
    }
  }
  var websocket_url = null;
  var wasm_ready = false;
  var version_dict = null;
  var api = null;
  var main_session = null;
  const libcurl_version = "0.7.4";
  const wisp_version = "1.1.1";
  function check_loaded(check_websocket) {
    if (!wasm_ready) {
      throw new Error("wasm not loaded yet, please call libcurl.load_wasm first");
    }
    if (!websocket_url && check_websocket) {
      throw new Error("websocket proxy url not set, please call libcurl.set_websocket");
    }
  }
  function set_websocket_url(url) {
    websocket_url = url;
    if (typeof Module.websocket === "undefined")
      Module.websocket = {};
    if (typeof SOCKFS.websocketArgs !== "undefined")
      SOCKFS.websocketArgs.url = url;
    Module.websocket.url = url;
    if (!main_session && wasm_ready) {
      setup_main_session();
    }
  }
  function get_version() {
    if (!wasm_ready) return null;
    if (version_dict) return version_dict;
    let version_ptr = _get_version();
    let version_str = UTF8ToString(version_ptr);
    _free(version_ptr);
    version_dict = JSON.parse(version_str);
    version_dict.lib = libcurl_version;
    version_dict.wisp = wisp_version;
    return version_dict;
  }
  function get_cacert() {
    return UTF8ToString(_get_cacert());
  }
  function setup_main_session() {
    main_session = new HTTPSession();
    api.fetch = main_session.fetch.bind(main_session);
  }
  function main() {
    wasm_ready = true;
    _init_curl();
    if (!main_session && websocket_url) {
      setup_main_session();
    }
    let load_event = new Event("libcurl_load");
    api.events.dispatchEvent(load_event);
    api.onload();
    if (ENVIRONMENT_IS_WEB) {
      document.dispatchEvent(load_event);
    }
  }
  function abort_callback(reason) {
    let abort_event = new CustomEvent("libcurl_abort", { detail: reason });
    api.events.dispatchEvent(abort_event);
    if (ENVIRONMENT_IS_WEB) {
      document.dispatchEvent(abort_event);
    }
  }
  function load_wasm(url) {
    if (wasm_ready) return;
    if (!wasmBinaryFile || !isDataURI(wasmBinaryFile)) {
      wasmBinaryFile = url;
      createWasm();
      run();
    }
    return new Promise((resolve, reject) => {
      if (wasm_ready) return resolve();
      api.events.addEventListener("libcurl_load", () => {
        resolve();
      }, { once: true });
      api.events.addEventListener("libcurl_abort", (event) => {
        reject(event.detail);
      }, { once: true });
    });
  }
  Module.onRuntimeInitialized = main;
  Module.onAbort = abort_callback;
  api = {
    set_websocket: set_websocket_url,
    load_wasm,
    get_cacert,
    get_error_string: get_error_str,
    wisp: {
      wisp_connections: _wisp_connections,
      reason_of,
      WispConnection,
      WispWebSocket
    },
    transport: "wisp",
    WebSocket: FakeWebSocket,
    CurlWebSocket,
    TLSSocket,
    HTTPSession,
    fetch() {
      check_loaded(true);
      throw new Error("not ready");
    },
    get copyright() {
      return copyright_notice;
    },
    get version() {
      return get_version();
    },
    get ready() {
      return wasm_ready;
    },
    get websocket_url() {
      return websocket_url;
    },
    get stdout() {
      return out;
    },
    set stdout(callback) {
      out = callback;
    },
    get stderr() {
      return err;
    },
    set stderr(callback) {
      err = callback;
    },
    get logger() {
      return logger;
    },
    set logger(func) {
      logger = func;
    },
    onload() {
    },
    events: new EventTarget()
  };
  return api;
}();

// src/main.ts
var WASM_PADRAO = (() => {
  try {
    const src = globalThis.document?.currentScript?.src;
    return src ? new URL("libcurl.wasm", src).href : void 0;
  } catch {
    return void 0;
  }
})();
var carga = null;
var WISP_REASONS = {
  3: "network",
  66: "dns",
  67: "no_response",
  68: "refused",
  71: "idle",
  72: "blocked",
  73: "throttled",
  97: "dns_no_response",
  144: "wisp_closed"
};
function browserProfile(userAgent) {
  const ua = userAgent || "";
  if (/Firefox\//.test(ua)) return "firefox155";
  if (/Chrome\/|Chromium\/|CriOS\/|Edg\//.test(ua)) return /Android/.test(ua) ? "chrome131_android" : "chrome152";
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return /iPhone|iPad|iPod/.test(ua) ? "safari270_ios" : "safari270";
  return void 0;
}
function headerOf(headers, name) {
  for (const k in headers) if (k.toLowerCase() === name) return headers[k];
  return void 0;
}
function userAgentOf(headers) {
  return headerOf(headers, "user-agent") ?? globalThis.navigator?.userAgent;
}
var PRIORIDADES = {
  document: "u=0, i",
  iframe: "u=0, i",
  frame: "u=0, i",
  style: "u=0",
  font: "u=0",
  script: "u=1",
  empty: "u=1, i",
  image: "i"
};
function withPriority(headers) {
  const destino = headerOf(headers, "sec-fetch-dest");
  const prioridade = destino === void 0 ? void 0 : PRIORIDADES[destino];
  if (prioridade !== void 0 && headerOf(headers, "priority") === void 0)
    return { ...headers, priority: prioridade };
  return headers;
}
var ORDEM_NAVEGACAO = [
  "content-length",
  "pragma",
  "cache-control",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
  "upgrade-insecure-requests",
  "content-type",
  "user-agent",
  "origin",
  "accept",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-user",
  "sec-fetch-dest",
  "sec-fetch-storage-access",
  "referer",
  "accept-encoding",
  "accept-language",
  "cookie",
  "priority"
];
var ORDEM_SUBRECURSO_ANTES = [
  "content-length",
  "pragma",
  "cache-control",
  "sec-ch-ua-platform",
  "user-agent",
  "sec-ch-ua",
  "content-type"
];
var ORDEM_SUBRECURSO_DEPOIS = [
  "sec-ch-ua-mobile",
  "accept",
  "origin",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
  "sec-fetch-storage-access",
  "referer",
  "accept-encoding",
  "accept-language",
  "cookie",
  "priority"
];
var CONHECIDOS = /* @__PURE__ */ new Set([...ORDEM_NAVEGACAO, ...ORDEM_SUBRECURSO_ANTES, ...ORDEM_SUBRECURSO_DEPOIS, "host"]);
function headerOrder(headers) {
  const daPagina = Object.keys(headers).map((k) => k.toLowerCase()).filter((k) => !CONHECIDOS.has(k) && !k.startsWith(":"));
  if (headerOf(headers, "sec-fetch-mode") === "navigate") {
    const i = ORDEM_NAVEGACAO.indexOf("user-agent");
    return [...ORDEM_NAVEGACAO.slice(0, i), ...daPagina, ...ORDEM_NAVEGACAO.slice(i)].join(",");
  }
  return [...ORDEM_SUBRECURSO_ANTES, ...daPagina, ...ORDEM_SUBRECURSO_DEPOIS].join(",");
}
var LibcurlClient = class {
  session;
  wisp;
  proxy;
  transport;
  connections;
  insecure;
  wasmUrl;
  // vssh fork: the hosts (URL.host, with the port when it is not the default) whose
  // certificate the person accepted on the TLS error page. libcurl reads `insecure` per
  // request, and curl only reuses a connection whose TLS settings match, so a connection
  // opened without verification never carries a request to another host.
  insecureHosts = /* @__PURE__ */ new Set();
  connectTimeoutMs;
  // vssh fork: the samples behind health(), newest last. Each one is a request that got its
  // headers on a NEW connection (a reused one has no handshake to measure), or a failure.
  amostras = [];
  constructor(options) {
    this.wisp = options.wisp ?? options.websocket;
    this.transport = options.transport;
    this.proxy = options.proxy;
    this.connections = options.connections;
    this.insecure = options.insecure;
    this.wasmUrl = options.wasm ?? WASM_PADRAO;
    this.connectTimeoutMs = options.connectTimeoutMs;
    if (!this.wisp.endsWith("/")) {
      throw new TypeError(
        "The Websocket URL must end with a trailing forward slash."
      );
    }
    if (!this.wisp.startsWith("ws://") && !this.wisp.startsWith("wss://")) {
      throw new TypeError(
        "The Websocket URL must use the ws:// or wss:// protocols."
      );
    }
    if (typeof options.proxy === "string") {
      let protocol = new URL(options.proxy).protocol;
      if (!["socks5h:", "socks4a:", "http:"].includes(protocol)) {
        throw new TypeError(
          "Only socks5h, socks4a, and http proxies are supported."
        );
      }
    }
  }
  async init() {
    if (this.transport) libcurl.transport = this.transport;
    if (!libcurl.ready) {
      if (!this.wasmUrl) throw new TypeError("libcurl.wasm: pass the `wasm` option with its URL.");
      carga ??= Promise.resolve(libcurl.load_wasm(this.wasmUrl)).catch((e) => {
        carga = null;
        throw e;
      });
      await carga;
      console.log("loaded libcurl.js v" + libcurl.version.lib);
      this.ready = true;
    }
    this.discardWispConnection();
    libcurl.set_websocket(this.wisp);
    this.session = new libcurl.HTTPSession({
      proxy: this.proxy,
      insecure: this.insecure
    });
    if (this.connections) this.session.set_connections(...this.connections);
    this.ready = libcurl.ready;
    if (this.ready) {
      console.log("running libcurl.js v" + libcurl.version.lib);
      return;
    }
  }
  ready = false;
  async meta() {
  }
  // vssh fork: libcurl.js keeps one WispConnection per wisp URL in a module-level map
  // (`libcurl.wisp.wisp_connections`) and hands it to every new socket until it emits close or
  // error. A WebSocket that goes silent without closing (a NAT or a load balancer that forgot
  // the pair) emits neither, so the HTTPSession that init() creates would open its streams on
  // the same dead connection, and a caller that re-runs init() to recover never gets a new one.
  // init() drops whatever connection the map holds for this URL, and the new session opens its
  // own.
  //
  // The old connection fails its streams at once and tells its WispWebSockets, whose close
  // listener deletes the map entry by URL. After that it stops dispatching: the browser fires
  // the socket's own close event much later, when the map already holds the new connection, and
  // the same listener would delete that one.
  discardWispConnection() {
    const connections = libcurl.wisp?.wisp_connections;
    if (!connections) return;
    for (const [url, connection] of Object.entries(connections)) {
      if (!url.startsWith(this.wisp)) continue;
      try {
        connection.on_ws_close?.();
      } catch {
      }
      try {
        connection.dispatchEvent(new CloseEvent("close"));
      } catch {
      }
      connection.dispatchEvent = () => true;
      delete connections[url];
      try {
        connection.ws?.close();
      } catch {
      }
    }
  }
  // vssh fork: replaces the set of hosts requested without TLS verification. The shell
  // detects this method by name, and an older transport without it keeps verifying every
  // host that the global `insecure` flag does not cover.
  setInsecureHosts(hosts) {
    this.insecureHosts = new Set(Array.from(hosts, (h) => String(h).toLowerCase()));
  }
  // vssh fork: a failed request carries the reason the wisp server gave for the connection, when
  // one closed for this host and port since the request started. The reason travels in the
  // message, as "[wisp 0x42]", because the error crosses to the service worker as text; the page
  // of error reads it there. Timeouts and failures for lack of an answer also count for health().
  comMotivo(e, remote, desde) {
    if (!(e instanceof Error) || !/error code (\d+)/.test(e.message)) return e;
    const codigo = Number(/error code (\d+)/.exec(e.message)[1]);
    const porta = Number(remote.port) || (remote.protocol === "https:" || remote.protocol === "wss:" ? 443 : 80);
    const motivo = libcurl.wisp?.reason_of?.(remote.hostname, porta, desde);
    if (codigo === 28 || motivo === 67 || motivo === 97 || motivo === 144) this.anotar({ falha: true });
    if (!motivo) return e;
    const novo = new TypeError(`${e.message} [wisp 0x${motivo.toString(16).padStart(2, "0")}]`);
    novo.wispReason = motivo;
    return novo;
  }
  // vssh fork: the certificate of a site, read by the same libcurl, CA bundle and wisp exit that
  // carry its pages: a GET on a new connection and a new TLS session, since libcurl only fills the
  // chain while the certificates are exchanged, aborted as soon as the headers arrive. A HEAD would
  // not do: its transfer ends with the headers, and libcurl has already let go of the TLS session
  // when they are read. The request itself skips verification so that the chain arrives even from
  // a server that would be refused, and libcurl checks it afterwards with the profile curl uses.
  // Rejects when no connection could be made at all.
  async certificateOf(url) {
    const parar = new AbortController();
    const r = await this.session.fetch(url, {
      redirect: "manual",
      credentials: "omit",
      signal: parar.signal,
      _vssh_certinfo: true
    });
    parar.abort();
    const flags = Number(r?.tls?.verify_flags);
    return {
      verified: flags === 0,
      verifyFlags: Number.isFinite(flags) ? flags : -1,
      certs: Array.isArray(r?.certinfo) ? r.certinfo : [],
      tls: { version: r?.tls?.version, cipher: r?.tls?.cipher }
    };
  }
  // vssh fork: changes the connection-phase ceiling of the requests that start from now on.
  // `undefined` goes back to the one compiled into libcurl.
  setConnectTimeout(ms) {
    this.connectTimeoutMs = Number.isFinite(ms) && ms > 0 ? Math.round(ms) : void 0;
  }
  // vssh fork: the wisp connection this transport uses, read from what it already received. A
  // connection that got a packet a moment ago is alive, and asking it something to find out would
  // only add a request to a link that may already be slow.
  wispState() {
    const connections = libcurl.wisp?.wisp_connections;
    let estado = { connected: false, lastPacketAgoMs: null, openStreams: 0 };
    if (!connections) return estado;
    for (const [url, c] of Object.entries(connections)) {
      if (!url.startsWith(this.wisp)) continue;
      const ultimo = Number(c.last_packet_at) || 0;
      estado = {
        connected: !!c.connected,
        lastPacketAgoMs: ultimo ? Math.max(0, Math.round(performance.now() - ultimo)) : null,
        openStreams: Object.keys(c.active_streams || {}).length
      };
    }
    return estado;
  }
  // vssh fork: the link health measured on the last two minutes of this transport's requests.
  health() {
    const agora = performance.now();
    this.amostras = this.amostras.filter((a) => agora - a.em < 12e4).slice(-40);
    const mediana = (v) => {
      if (!v.length) return null;
      const o = [...v].sort((a, b) => a - b);
      const m = o.length >> 1;
      return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2);
    };
    const handshakes = this.amostras.filter((a) => a.handshakeMs != null).slice(-10).map((a) => a.handshakeMs);
    const ttfbs = this.amostras.filter((a) => a.ttfbMs != null).slice(-10).map((a) => a.ttfbMs);
    const falhas = this.amostras.filter((a) => a.falha && agora - a.em < 6e4).length;
    const handshakeMs = mediana(handshakes);
    const samples = handshakes.length + falhas;
    let state = "unknown";
    if (falhas >= 2 || handshakes.length >= 3 && handshakeMs > 3e3) state = "degraded";
    else if (handshakes.length >= 3) state = "ok";
    return { state, handshakeMs, ttfbMs: mediana(ttfbs), failures: falhas, samples };
  }
  anotar(amostra) {
    this.amostras.push({ em: performance.now(), ...amostra });
    if (this.amostras.length > 80) this.amostras.splice(0, this.amostras.length - 40);
  }
  async request(remote, method, body, headers, signal) {
    let headersObj = {};
    for (let [key, value] of headers) {
      headersObj[key] = value;
    }
    const perfil = browserProfile(userAgentOf(headersObj));
    if (perfil) headersObj = withPriority(headersObj);
    const inicio = Date.now();
    let payload;
    try {
      payload = await this.session.fetch(remote.href, {
        method,
        headers: headersObj,
        body,
        redirect: "manual",
        signal,
        insecure: this.insecure || this.insecureHosts.has(remote.host.toLowerCase()),
        _vssh_impersonate: perfil,
        ...perfil ? { _vssh_header_order: headerOrder(headersObj) } : {},
        ...this.connectTimeoutMs ? { _vssh_connect_timeout_ms: this.connectTimeoutMs } : {}
      });
    } catch (e) {
      throw this.comMotivo(e, remote, inicio);
    }
    const t = payload?.timing;
    if (t && !t.reused && t.tls_us > 0) {
      this.anotar({
        handshakeMs: Math.round((t.tls_us - t.connect_us) / 1e3),
        ttfbMs: Math.round((t.ttfb_us - t.tls_us) / 1e3)
      });
    }
    return {
      body: payload.body,
      headers: payload.raw_headers,
      // vssh fork: a Response, which every layer above builds, refuses a status over 599. The 999 that
      // some sites answer to a robot arrives as 599, with its body.
      status: Math.min(payload.status, 599),
      statusText: payload.statusText
    };
  }
  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    let headersObj = {};
    for (let [key, value] of requestHeaders) {
      headersObj[key] = value;
    }
    let socket = new libcurl.WebSocket(url.toString(), protocols, {
      headers: headersObj,
      insecure: this.insecure || this.insecureHosts.has(url.host.toLowerCase()),
      impersonate: browserProfile(userAgentOf(headersObj))
    });
    socket.binaryType = "arraybuffer";
    socket.onopen = (event) => {
      onopen(socket.protocol, "");
    };
    socket.onclose = (event) => {
      onclose(event.code, event.reason);
    };
    socket.onerror = (event) => {
      onerror("");
    };
    socket.onmessage = (event) => {
      onmessage(event.data);
    };
    return [
      (data) => {
        socket.send(data);
      },
      (code, reason) => {
        socket.close(code, reason);
      }
    ];
  }
};

// src/worker.ts
var WORKER_NAME = "vssh-libcurl";
var THIS_SCRIPT = (() => {
  try {
    return globalThis.document?.currentScript?.src || void 0;
  } catch {
    return void 0;
  }
})();
function serialize(e) {
  return {
    name: String(e?.name || "Error"),
    message: String(e?.message ?? e),
    ...typeof e?.wispReason === "number" ? { wispReason: e.wispReason } : {}
  };
}
function deserialize(e) {
  if (e.name === "AbortError") return new DOMException(e.message, "AbortError");
  const error = e.name === "TypeError" ? new TypeError(e.message) : new Error(e.message);
  if (e.wispReason !== void 0) error.wispReason = e.wispReason;
  return error;
}
var clock = () => performance.timeOrigin + performance.now();
var LibcurlWorkerClient = class {
  ready = false;
  insecure;
  // What the callers of LibcurlClient use of its session: closing it before a new init().
  session = {
    close: () => {
      if (this.inPage) this.inPage.session?.close?.();
      else this.post({ type: "closeSession" });
    }
  };
  worker = null;
  // The transport of a page whose Worker never started.
  inPage = null;
  // Whether the Worker ever answered: one that did and then died is opened again.
  answered = false;
  script;
  options;
  pending = /* @__PURE__ */ new Map();
  sockets = /* @__PURE__ */ new Map();
  nextId = 0;
  insecureHosts = [];
  connectTimeoutMs;
  state = null;
  constructor(options) {
    const { script, ...rest } = options;
    const url = script ?? THIS_SCRIPT;
    if (!url) throw new TypeError("LibcurlWorkerClient: pass the `script` option with the URL of this bundle.");
    new LibcurlClient(rest);
    this.script = url;
    this.insecure = options.insecure;
    this.connectTimeoutMs = options.connectTimeoutMs;
    this.options = {
      ...rest,
      wasm: new URL(options.wasm ?? "libcurl.wasm", options.wasm ? location.href : url).href
    };
  }
  async init() {
    if (!this.inPage) {
      try {
        if (!this.worker) this.open();
        await this.call({ type: "init", options: this.options });
        this.ready = true;
        return;
      } catch (e) {
        if (this.answered) throw e;
        console.warn("libcurl: the transport worker did not start; running on the page.", e);
      }
      this.inPage = new LibcurlClient(this.options);
      this.inPage.setInsecureHosts(this.insecureHosts);
      this.inPage.setConnectTimeout(this.connectTimeoutMs);
    }
    await this.inPage.init();
    this.ready = true;
  }
  open() {
    const worker = new Worker(this.script, { name: WORKER_NAME });
    worker.onmessage = ({ data }) => {
      this.answered = true;
      this.receive(data);
    };
    worker.onerror = (e) => {
      e.preventDefault();
      if (this.answered && !/RuntimeError/.test(e.message)) {
        console.error("libcurl: uncaught in the transport worker:", e.message);
        return;
      }
      this.drop(worker, new Error(e.message || "the transport worker failed"));
    };
    this.worker = worker;
    this.post({ type: "insecureHosts", hosts: this.insecureHosts });
    this.post({ type: "connectTimeout", ms: this.connectTimeoutMs });
  }
  async meta() {
  }
  post(message, transfer = []) {
    this.worker?.postMessage(message, transfer);
  }
  call(message, transfer = []) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      if (!this.worker) return reject(new Error("the transport worker is not running"));
      this.pending.set(id, { resolve, reject });
      try {
        this.post({ ...message, id }, transfer);
      } catch (e) {
        this.pending.delete(id);
        reject(e);
      }
    });
  }
  // A Worker that died takes every request and socket with it. The next init() opens another.
  drop(worker, reason) {
    if (this.worker !== worker) return;
    worker.terminate();
    this.worker = null;
    this.ready = false;
    this.state = null;
    const pending = [...this.pending.values()];
    const sockets = [...this.sockets.values()];
    this.pending.clear();
    this.sockets.clear();
    for (const p of pending) p.reject(reason);
    for (const s of sockets) s.onclose(1006, "");
  }
  receive(data) {
    switch (data.type) {
      case "result":
      case "error": {
        const p = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.type === "result") p?.resolve(data.value);
        else p?.reject(deserialize(data.error));
        return;
      }
      case "state":
        this.state = data;
        return;
      case "open":
        this.sockets.get(data.id)?.onopen(data.protocol, data.extensions);
        return;
      case "message":
        this.sockets.get(data.id)?.onmessage(data.data);
        return;
      case "failed":
        this.sockets.get(data.id)?.onerror(data.error);
        return;
      case "closed": {
        const s = this.sockets.get(data.id);
        this.sockets.delete(data.id);
        s?.onclose(data.code, data.reason);
        return;
      }
    }
  }
  setInsecureHosts(hosts) {
    this.insecureHosts = Array.from(hosts, String);
    this.inPage?.setInsecureHosts(this.insecureHosts);
    this.post({ type: "insecureHosts", hosts: this.insecureHosts });
  }
  setConnectTimeout(ms) {
    this.connectTimeoutMs = ms;
    this.inPage?.setConnectTimeout(ms);
    this.post({ type: "connectTimeout", ms });
  }
  certificateOf(url) {
    if (this.inPage) return this.inPage.certificateOf(url);
    return this.call({ type: "certificate", url });
  }
  // The Worker says what changed at most every STATE_EVERY_MS, and the age of the last packet is
  // counted here, up to the moment of the question.
  wispState() {
    if (this.inPage) return this.inPage.wispState();
    const s = this.state;
    return {
      connected: !!s?.connected,
      lastPacketAgoMs: s?.lastPacketAt != null ? Math.max(0, Math.round(clock() - s.lastPacketAt)) : null,
      openStreams: s?.openStreams ?? 0
    };
  }
  health() {
    if (this.inPage) return this.inPage.health();
    return this.state?.health ?? { state: "unknown", handshakeMs: null, ttfbMs: null, failures: 0, samples: 0 };
  }
  async request(remote, method, body, headers, signal) {
    if (this.inPage) return this.inPage.request(remote, method, body, headers, signal);
    if (signal?.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    const list = [];
    for (const [key, value] of headers) list.push([key, value]);
    let payload = body;
    const transfer = [];
    if (body instanceof ReadableStream) transfer.push(body);
    else if (body instanceof FormData || body instanceof URLSearchParams) {
      const written = new Response(body);
      const type = written.headers.get("content-type");
      if (type && !list.some(([k]) => k.toLowerCase() === "content-type")) list.push(["content-type", type]);
      payload = await written.arrayBuffer();
    }
    const id = this.nextId;
    const answer = this.call({ type: "request", url: remote.href, method, body: payload, headers: list }, transfer);
    if (!signal) return answer;
    signal.addEventListener("abort", () => this.post({ type: "abort", id }), { once: true });
    return answer;
  }
  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    if (this.inPage)
      return this.inPage.connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror);
    const id = this.nextId++;
    const headers = [];
    for (const [key, value] of requestHeaders) headers.push([key, value]);
    this.sockets.set(id, { onopen, onmessage, onclose, onerror });
    if (this.worker) this.post({ type: "connect", id, url: url.href, protocols: [...protocols], headers });
    else
      queueMicrotask(() => {
        this.sockets.delete(id);
        onerror("the transport worker is not running");
        onclose(1006, "");
      });
    return [
      (data) => this.post({ type: "send", id, data }),
      (code, reason) => this.post({ type: "close", id, code, reason })
    ];
  }
};
var STATE_EVERY_MS = 500;
var READ_AHEAD_BYTES = 1024 * 1024;
function serve() {
  const scope = globalThis;
  const post = (m, transfer = []) => scope.postMessage(m, transfer);
  let client = null;
  let hosts = [];
  let timeout;
  const aborts = /* @__PURE__ */ new Map();
  const sockets = /* @__PURE__ */ new Map();
  let last = "";
  const report = () => {
    if (!client) return;
    const { connected, lastPacketAgoMs, openStreams } = client.wispState();
    const health = client.health();
    const lastPacketAt = lastPacketAgoMs === null ? null : Math.round(clock() - lastPacketAgoMs);
    const now = JSON.stringify([connected, lastPacketAt === null ? null : Math.round(lastPacketAt / 50), openStreams, health]);
    if (now === last) return;
    last = now;
    post({ type: "state", connected, lastPacketAt, openStreams, health });
  };
  setInterval(report, STATE_EVERY_MS);
  const untilEnd = (id, body) => {
    const reader = body.getReader();
    let chunks = [];
    let size = 0;
    let end = null;
    let arrived = null;
    let taken = null;
    (async () => {
      try {
        for (; ; ) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          size += value.byteLength;
          arrived?.();
          if (size >= READ_AHEAD_BYTES) await new Promise((ok) => taken = ok);
        }
        end = {};
      } catch (error) {
        end = { error };
      }
      aborts.delete(id);
      arrived?.();
    })();
    return new ReadableStream(
      {
        async pull(controller) {
          if (!size && !end) await new Promise((ok) => arrived = ok);
          arrived = null;
          if (size) {
            const all = chunks.length === 1 ? chunks[0] : new Uint8Array(size);
            if (chunks.length > 1) {
              let at = 0;
              for (const c of chunks) {
                all.set(c, at);
                at += c.byteLength;
              }
            }
            chunks = [];
            size = 0;
            taken?.();
            taken = null;
            controller.enqueue(all);
          } else if (end && "error" in end) throw end.error;
          else controller.close();
        },
        cancel(reason) {
          aborts.delete(id);
          taken?.();
          return reader.cancel(reason);
        }
      },
      { highWaterMark: 0 }
    );
  };
  const handle = async (m) => {
    switch (m.type) {
      case "init":
        client ??= new LibcurlClient(m.options);
        client.setInsecureHosts(hosts);
        if (timeout !== void 0) client.setConnectTimeout(timeout);
        await client.init();
        report();
        return post({ type: "result", id: m.id, value: null });
      case "insecureHosts":
        hosts = m.hosts;
        client?.setInsecureHosts(hosts);
        return;
      case "connectTimeout":
        timeout = m.ms;
        client?.setConnectTimeout(m.ms);
        return;
      case "closeSession":
        client?.session?.close?.();
        return;
      case "certificate":
        return post({ type: "result", id: m.id, value: await client.certificateOf(m.url) });
      case "request": {
        const abort = new AbortController();
        aborts.set(m.id, abort);
        try {
          const r = await client.request(new URL(m.url), m.method, m.body, m.headers, abort.signal);
          if (!(r.body instanceof ReadableStream)) {
            aborts.delete(m.id);
            return post({ type: "result", id: m.id, value: r });
          }
          const body = untilEnd(m.id, r.body);
          return post({ type: "result", id: m.id, value: { ...r, body } }, [body]);
        } catch (e) {
          aborts.delete(m.id);
          throw e;
        }
      }
      case "abort":
        aborts.get(m.id)?.abort();
        aborts.delete(m.id);
        return;
      case "connect":
        sockets.set(
          m.id,
          client.connect(
            new URL(m.url),
            m.protocols,
            m.headers,
            (protocol, extensions) => post({ type: "open", id: m.id, protocol, extensions }),
            (data) => post({ type: "message", id: m.id, data }, data instanceof ArrayBuffer ? [data] : []),
            (code, reason) => {
              sockets.delete(m.id);
              post({ type: "closed", id: m.id, code, reason });
            },
            (error) => post({ type: "failed", id: m.id, error })
          )
        );
        return;
      case "send":
        sockets.get(m.id)?.[0](m.data);
        return;
      case "close":
        sockets.get(m.id)?.[1](m.code, m.reason);
        return;
    }
  };
  scope.onmessage = async ({ data }) => {
    try {
      await handle(data);
    } catch (e) {
      report();
      if (data.type === "connect") {
        post({ type: "failed", id: data.id, error: String(e?.message ?? e) });
        post({ type: "closed", id: data.id, code: 1006, reason: "" });
      } else if ("id" in data && data.type !== "send" && data.type !== "close")
        post({ type: "error", id: data.id, error: serialize(e) });
    }
  };
}
if (typeof globalThis.importScripts === "function" && typeof globalThis.document === "undefined" && globalThis.name === WORKER_NAME)
  serve();

if(__exports != exports)module.exports = exports;return module.exports}));
