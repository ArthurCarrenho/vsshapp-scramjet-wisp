import { basicTest } from "../../testcommon.ts";

// A page is free to use `location`, `top`, `parent` and `eval` as ordinary
// local names. The rewriter has no scope analysis, so it has to be careful:
// wrapping a *shadowed* identifier is harmless (wrapfn only substitutes when
// the value is identical to the real global), but rewriting a *declaration* is
// not.
//
// `var location = …` currently becomes
//   var $scramjet$temploc = …; $scramjet$tryset(location,"=",$scramjet$temploc)
//     || (location = $scramjet$temploc);
// so the local binding is renamed out from under the rest of the function and
// the value is pushed at the *global* `location` instead. Every later read of
// the page's own variable resolves to the location proxy.

export default [
	basicTest({
		name: "shadow-wasm-exports-and-window-keys",
		js: `
			const bytes = new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,127,3,2,1,0,7,7,1,3,116,111,112,0,0,10,6,1,4,0,65,42,11]);
			const { instance } = await WebAssembly.instantiate(bytes);
			assertEqual(instance.exports.top(), 42, "a WebAssembly export called top");
			assertEqual(Object.keys(instance.exports).join(), "top", "its keys");
			assert(Object.isFrozen(instance.exports) && instance.exports === instance.exports, "frozen and stable");
			const doMotor = [];
			for (const k in window) if (k.startsWith("$scram")) doMotor.push(k);
			assertEqual(doMotor.join(), "", "for...in over window");
			const canal = new MessageChannel();
			const origem = new Promise((r) => { canal.port2.onmessage = (e) => r(e.origin); });
			canal.port1.postMessage(1);
			assertEqual(await origem, "", "a MessagePort message has no origin");
		`,
	}),
	basicTest({
		name: "shadow-objects-without-a-prototype",
		js: `
			const r = /(?<top>a)(?<parent>b)/d.exec("ab");
			assertEqual(r.groups.top + r.groups.parent, "ab", "regexp groups");
			assertEqual(r.indices.groups.parent.join(), "1,2", "indices.groups");
			assertEqual([..."aXa".matchAll(/(?<location>a)/g)].map((m) => m.groups.location).join(), "a,a", "matchAll");
			assertEqual(Object.getPrototypeOf(r.groups), null, "groups still has no prototype");
			const o = { __proto__: null, parent: 1, "top": 2 };
			assertEqual(o.parent + o.top, 3, "a { __proto__: null } literal");
			assertEqual(Object.getPrototypeOf(o), null, "the literal still has no prototype");
			assertEqual(Object.keys(o).join(), "parent,top", "its keys");
			const fonte = "export function parent() { return 1 } export const { location, b: [top] } = { location: 2, b: [3] }\\nconst x = 4; export { x as eval }";
			const m = await import(URL.createObjectURL(new Blob([fonte], { type: "text/javascript" })));
			assertEqual([m.parent(), m.location, m.top, m.eval].join(), "1,2,3,4", "a module namespace");
			const a = { location: 1, parent: 2, top: 3 };
			delete a?.location; delete (a.parent); delete a["top"];
			assertEqual(Object.keys(a).length, 0, "delete in a chain and in parentheses");
		`,
	}),
	basicTest({
		name: "shadow-named-properties",
		js: `
			const p = document.createElement("p");
			p.dataset.parent = "#x";
			assertEqual(p.outerHTML, '<p data-parent="#x"></p>', "dataset writes the site's name");
			assertEqual(p.dataset.parent, "#x", "dataset reads it back");
			assert(p.dataset === p.dataset && p.dataset instanceof DOMStringMap, "dataset identity");
			localStorage.top = "y";
			assertEqual(localStorage.getItem("top"), "y", "localStorage writes the site's name");
			assertEqual(localStorage.top, "y", "localStorage reads it back");
			delete localStorage.top;
			assertEqual(localStorage.top, undefined, "localStorage deletes it");
		`,
	}),
	basicTest({
		name: "shadow-super-members",
		js: `
			class Base {
				get parent() { return this._p; }
				set parent(v) { this._p = v; }
				get top() { return 7; }
				eval(x) { return x; }
				postMessage(a, b) { return [a, b, this._p].join(); }
				static get location() { return "base"; }
			}
			class Filha extends Base {
				get parent() { return super.parent; }
				set parent(v) { super.parent = v; }
				get top() { return super["top"] + 1; }
				eval(x) { return super.eval(x); }
				postMessage(a, b) { return super.postMessage(a, b); }
				ler(nome) { return super[nome]; }
				static get location() { return super.location + "!"; }
			}
			const f = new Filha();
			f.parent = 3;
			assertEqual(f.parent, 3, "super.parent as getter and setter");
			assertEqual(f.top, 8, "super['top']");
			assertEqual(f.eval("1+1"), "1+1", "super.eval()");
			assertEqual(f.postMessage(1, 2), "1,2,3", "super.postMessage()");
			assertEqual(f.ler("parent"), 3, "super[name]");
			assertEqual(Filha.location, "base!", "a static super.location");
		`,
	}),
	basicTest({
		name: "shadowing-let-const",
		js: `
			{
				let location = 1, top = 2, parent = 3;
				assertEqual(location, 1, "let location");
				assertEqual(top, 2, "let top");
				assertEqual(parent, 3, "let parent");
			}
			{
				const location = "c";
				assertEqual(location, "c", "const location");
			}
			assertEqual((function () { let location = 6; return location; })(), 6, "let inside a function");
		`,
	}),
	basicTest({
		name: "shadowing-params",
		js: `
			assertEqual((function (location) { return location; })(5), 5, "parameter named location");
			assertEqual((function (top, parent) { return top + parent; })(1, 2), 3, "parameters named top/parent");
			assertEqual(((location) => location)("arrow"), "arrow", "arrow parameter");
			assertEqual((function ({ location }) { return location; })({ location: 9 }), 9, "destructured parameter");
			assertEqual((function (location = 4) { return location; })(), 4, "default parameter");
			assertEqual((function (...location) { return location.length; })(1, 2), 2, "rest parameter");
		`,
	}),
	basicTest({
		name: "shadowing-catch-and-function-decl",
		js: `
			assertEqual((function () { try { throw 5; } catch (location) { return location; } })(), 5, "catch parameter");
			assertEqual((function () { function location() { return "fn"; } return location(); })(), "fn", "function declaration named location");
			assertEqual((function () { class location {} return typeof location; })(), "function", "class declaration named location");
		`,
	}),
	// `var { location: here } = globalThis` binds `here`, not `location`: the key is only the
	// name read from the object. Consent managers and tag loaders grab the globals this way in
	// one declaration, and a key rewritten to the temporary name left them with `undefined`.
	basicTest({
		name: "shadowing-var-destructured-location-key",
		js: `
			var { location: here, parent: above } = globalThis;
			assertEqual(typeof here, "object", "the location key reads the page location");
			assertEqual(here.href, location.href, "same address as location");
			assert(above !== undefined, "the neighbour key still binds");
			(function () {
				var { location: { hostname } } = globalThis;
				assertEqual(hostname, location.hostname, "nested pattern under the key");
			})();
			var { location: plain = 1 } = { location: 7 };
			assertEqual(plain, 7, "plain object with a location key");
			for (var { location: each } of [{ location: "a" }]) assertEqual(each, "a", "for-of declaration");
		`,
	}),
	basicTest({
		name: "shadowing-var-top-parent",
		js: `
			assertEqual((function () { var top = 6; return top; })(), 6, "var top");
			assertEqual((function () { var parent = 7; return parent; })(), 7, "var parent");
			assertEqual((function () { var eval = 8; return eval; })(), 8, "var eval");
			assertEqual(new Function("var top = 6; return top")(), 6, "var top inside a Function body");
		`,
	}),

	// ------------------------------------------------------------------
	// var location
	// ------------------------------------------------------------------
	basicTest({
		// KNOWN FAILURE: the declaration is renamed to $scramjet$temploc and the
		// initializer is assigned to the real global location instead.
		name: "shadowing-var-location",
		js: `
			assertEqual((function () { var location = 6; return location; })(), 6, "var location in a function");
		`,
	}),
	basicTest({
		// The value is pushed at the global `location`, so this guards the worst
		// case: a page that writes `var location = "/somewhere"` must not end up
		// navigating itself.
		name: "shadowing-var-location-must-not-navigate",
		js: `
			const before = location.href;
			(function () { var location = "#hijacked"; })();
			await new Promise((r) => setTimeout(r, 300));
			assertEqual(location.href, before, "a local var named location must not navigate the page");
		`,
	}),
	basicTest({
		// KNOWN FAILURE
		name: "shadowing-var-location-declare-then-assign",
		js: `
			assertEqual((function () { var location; location = 6; return location; })(), 6, "declare then assign");
		`,
	}),
	basicTest({
		// KNOWN FAILURE
		name: "shadowing-var-location-multi-declarator",
		js: `
			assertEqual((function () { var a = 1, location = 6; return location; })(), 6, "second declarator in a var statement");
		`,
	}),
	basicTest({
		// KNOWN FAILURE
		name: "shadowing-var-location-nested-block",
		js: `
			assertEqual((function () { { var location = 6; } return location; })(), 6, "var location declared in a nested block");
		`,
	}),
	basicTest({
		// KNOWN FAILURE
		name: "shadowing-var-location-arrow",
		js: `
			assertEqual((() => { var location = 6; return location; })(), 6, "var location in an arrow function");
		`,
	}),
	basicTest({
		// KNOWN FAILURE
		name: "shadowing-var-location-closure",
		js: `
			assertEqual((function () {
				var location = 6;
				return (function () { return location; })();
			})(), 6, "a nested closure reads the outer var");
		`,
	}),
	basicTest({
		// KNOWN FAILURE: `for (var location = 0; …)` is the same declaration
		// path, so the loop counter is assigned to the global on every entry.
		name: "shadowing-var-location-for-loop",
		js: `
			assertEqual((function () {
				var out;
				for (var location = 0; location < 3; location++) out = location;
				return out;
			})(), 2, "var location as a loop counter");
		`,
	}),
	basicTest({
		// KNOWN FAILURE
		name: "shadowing-var-location-function-ctor",
		js: `
			assertEqual(new Function("var location = 6; return location")(), 6, "var location inside a Function body");
		`,
	}),
];
