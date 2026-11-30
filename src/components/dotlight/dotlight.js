import { cloneElement as e, createContext as t, useContext as n, useEffect as r, useId as i, useLayoutEffect as a, useMemo as o, useRef as s, useState as c, useSyncExternalStore as l } from "react";
import { Fragment as u, jsx as d, jsxs as f } from "react/jsx-runtime";
// src/lib/tokens.ts
var p = {
	blue: "#3d8bff",
	green: "#34d058",
	pink: "#ff3d9a",
	violet: "#9d5cff",
	teal: "#1fd0c8",
	yellow: "#ffd426",
	slate: "#b4b4c0",
	orange: "#ff8a1e",
	red: "#ff3b4d"
}, m = Object.keys(p);
function h(e, t = "blue") {
	let n = e ?? t;
	return n in p ? p[n] : n;
}
// src/lib/react/spotlight.tsx
var g = t(null);
function _({ children: e, disabled: t = !1 }) {
	let [n, r] = c(null), i = o(() => ({
		focus: t ? null : n,
		enter: (e) => r(e),
		leave: (e) => r((t) => t === e ? null : t),
		clear: () => r(null)
	}), [n, t]);
	return /* @__PURE__ */ d(g.Provider, {
		value: i,
		children: e
	});
}
function v() {
	return n(g);
}
function y(e) {
	let t = v(), n = e !== void 0 && t?.focus === e;
	return {
		focused: n,
		dimmed: !!t?.focus && !n,
		handlers: e !== void 0 && t ? {
			onPointerEnter: () => t.enter(e),
			onPointerLeave: () => t.leave(e),
			onFocus: () => t.enter(e),
			onBlur: () => t.leave(e)
		} : {}
	};
}
// src/lib/engine/surface.ts
function b(e, t = e) {
	return {
		top: t,
		right: e,
		bottom: e,
		left: e
	};
}
var x = (() => {
	if (typeof document > "u") return !1;
	let e = document.createElement("canvas").getContext("2d");
	return e !== null && "filter" in e;
})(), S = 16, C = class {
	canvas;
	overhang;
	ctx;
	layer;
	lctx;
	half;
	hctx;
	quarter;
	qctx;
	drawn = null;
	width = 0;
	height = 0;
	dpr = 1;
	constructor(e, t) {
		this.canvas = e, this.overhang = t, this.layer = document.createElement("canvas"), this.half = document.createElement("canvas"), this.quarter = document.createElement("canvas"), this.ctx = w(e), this.lctx = w(this.layer), this.hctx = w(this.half), this.qctx = w(this.quarter);
	}
	resize(e, t, n) {
		if (e === this.width && t === this.height && n === this.dpr) return;
		this.width = e, this.height = t, this.dpr = n;
		let r = this.overhang, i = Math.max(1, Math.round((e + r.left + r.right) * n)), a = Math.max(1, Math.round((t + r.top + r.bottom) * n));
		for (let e of [this.canvas, this.layer]) e.width = i, e.height = a;
		this.half.width = Math.ceil(i / 2), this.half.height = Math.ceil(a / 2), this.quarter.width = Math.ceil(i / 4), this.quarter.height = Math.ceil(a / 4), this.drawn = null;
	}
	begin() {
		let e = this.lctx, t = this.dpr;
		e.setTransform(1, 0, 0, 1, 0, 0), e.globalAlpha = 1, e.globalCompositeOperation = "source-over";
		let n = this.drawn;
		return n ? e.clearRect(n.x, n.y, n.w, n.h) : e.clearRect(0, 0, this.layer.width, this.layer.height), e.setTransform(t, 0, 0, t, this.overhang.left * t, this.overhang.top * t), e;
	}
	end(e = 1, t) {
		let n = this.area(t ?? {
			x: 0,
			y: 0,
			w: this.width,
			h: this.height
		}, e > 0 ? S : 2), r = this.ctx;
		r.setTransform(1, 0, 0, 1, 0, 0), r.globalAlpha = 1;
		let i = this.drawn;
		if (i && r.clearRect(i.x, i.y, i.w, i.h), r.clearRect(n.x, n.y, n.w, n.h), x && e > 0 && n.w > 0 && n.h > 0) {
			let t = this.dpr, i = this.hctx, a = this.qctx, o = n.x / 2, s = n.y / 2, c = n.w / 2, l = n.h / 2, u = n.x / 4, d = n.y / 4, f = n.w / 4, p = n.h / 4;
			i.clearRect(0, 0, this.half.width, this.half.height), i.filter = `blur(${1.5 * t}px)`, i.drawImage(this.layer, n.x, n.y, n.w, n.h, o, s, c, l), i.filter = "none", a.clearRect(0, 0, this.quarter.width, this.quarter.height), a.filter = `blur(${3 * t}px)`, a.drawImage(this.half, o, s, c, l, u, d, f, p), a.filter = "none", r.globalAlpha = Math.min(1, .55 * e), r.drawImage(this.quarter, u, d, f, p, n.x, n.y, n.w, n.h), r.globalAlpha = Math.min(1, .7 * e), r.drawImage(this.half, o, s, c, l, n.x, n.y, n.w, n.h), r.globalAlpha = 1;
		}
		r.drawImage(this.layer, n.x, n.y, n.w, n.h, n.x, n.y, n.w, n.h), this.drawn = n;
	}
	area(e, t) {
		let n = this.overhang, r = this.dpr, i = this.canvas.width, a = this.canvas.height, o = Math.max(0, Math.floor((e.x - t + n.left) * r / 4) * 4), s = Math.max(0, Math.floor((e.y - t + n.top) * r / 4) * 4), c = Math.min(i, Math.ceil((e.x + e.w + t + n.left) * r / 4) * 4), l = Math.min(a, Math.ceil((e.y + e.h + t + n.top) * r / 4) * 4);
		return {
			x: o,
			y: s,
			w: Math.max(0, c - o),
			h: Math.max(0, l - s)
		};
	}
};
function w(e) {
	let t = e.getContext("2d");
	if (!t) throw Error("dotlight: 2D canvas is not available");
	return t;
}
// src/lib/engine/ticker.ts
var T = /* @__PURE__ */ new Set(), E = 0, D = 0;
function O(e) {
	let t = Math.min(.05, Math.max(0, (e - D) / 1e3));
	D = e;
	for (let n of T) n(e / 1e3, t);
	E = T.size ? requestAnimationFrame(O) : 0;
}
function k(e) {
	return T.add(e), E ||= (D = performance.now(), requestAnimationFrame(O)), () => {
		T.delete(e);
	};
}
// src/lib/react/hooks.ts
var A = "(prefers-reduced-motion: reduce)";
function j(e) {
	let t = window.matchMedia(A);
	return t.addEventListener("change", e), () => t.removeEventListener("change", e);
}
function M() {
	return l(j, () => window.matchMedia(A).matches, () => !1);
}
function N(e, t = !0) {
	let n = s(e);
	a(() => {
		n.current = e;
	}), r(() => {
		if (t) return k((e, t) => n.current(e, t));
	}, [t]);
}
var P = (e) => e < .5 ? 4 * e ** 3 : 1 - (-2 * e + 2) ** 3 / 2, F = (e) => 1 - (1 - e) ** 3;
function I(e, { duration: t = .6, ease: n = F } = {}) {
	let r = M(), [i, a] = c(e), o = s({
		from: e,
		to: e,
		start: 0,
		running: !1
	});
	return o.current.to !== e && (o.current = {
		from: i,
		to: e,
		start: -1,
		running: !0
	}), N((e) => {
		let i = o.current;
		if (!i.running) return;
		i.start < 0 && (i.start = e);
		let s = r || t <= 0 ? 1 : Math.min(1, (e - i.start) / t);
		a(i.from + (i.to - i.from) * n(s)), s >= 1 && (i.running = !1);
	}, o.current.running), i;
}
var L = 30;
function R(e, t) {
	let n = s(null), i = s(null), o = s(e), c = s(!0);
	a(() => {
		o.current = e, c.current = !0;
	});
	let { top: l, right: u, bottom: d, left: f } = t;
	return r(() => {
		let e = n.current, t = i.current;
		if (!e || !t) return;
		let r = new C(t, {
			top: l,
			right: u,
			bottom: d,
			left: f
		}), a = !0, s = () => r.resize(e.clientWidth, e.clientHeight, window.devicePixelRatio || 1);
		s();
		let p = new ResizeObserver(s);
		p.observe(e);
		let m = new IntersectionObserver(([e]) => a = e?.isIntersecting ?? !0, { rootMargin: "120px" });
		m.observe(e);
		let h = 0, g = k((e, t) => {
			a && (h += t, !c.current && h < 1 / L - .004 || ((window.devicePixelRatio || 1) !== r.dpr && s(), c.current = o.current(r, e, h) !== !1, h = 0));
		});
		return () => {
			g(), p.disconnect(), m.disconnect();
		};
	}, [
		l,
		u,
		d,
		f
	]), {
		boxRef: n,
		canvasRef: i,
		canvasStyle: {
			position: "absolute",
			left: -f,
			top: -l,
			width: `calc(100% + ${f + u}px)`,
			height: `calc(100% + ${l + d}px)`,
			pointerEvents: "none"
		}
	};
}
// src/lib/react/cx.ts
function z(...e) {
	return e.filter(Boolean).join(" ");
}
function B(e, t) {
	if (!e) return t;
	let n = h(e), r = parseInt(n.length === 4 ? [...n.slice(1)].map((e) => e + e).join("") : n.slice(1), 16);
	return {
		...t,
		"--dl-c": n,
		"--dl-c-rgb": `${r >> 16 & 255} ${r >> 8 & 255} ${r & 255}`
	};
}
// src/lib/components/Icon.tsx
var V = "stroke=\"#121214\" stroke-opacity=\".6\"", H = "fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"", ee = {
	apps: "<rect x=\"1.5\" y=\"1.5\" width=\"5.6\" height=\"5.6\" rx=\"1.7\" fill=\"currentColor\"/><rect x=\"8.9\" y=\"1.5\" width=\"5.6\" height=\"5.6\" rx=\"1.7\" fill=\"currentColor\" opacity=\".55\"/><rect x=\"1.5\" y=\"8.9\" width=\"5.6\" height=\"5.6\" rx=\"1.7\" fill=\"currentColor\" opacity=\".55\"/><rect x=\"8.9\" y=\"8.9\" width=\"5.6\" height=\"5.6\" rx=\"1.7\" fill=\"currentColor\"/>",
	terminal: `<rect x="1" y="2.5" width="14" height="11" rx="2.6" fill="currentColor"/><path d="M4.3 6.1 6.7 8l-2.4 1.9M8.3 10.3h3.4" fill="none" ${V} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
	photo: "<path d=\"M1 13.6 5.7 6.2l3.2 4.6 1.9-2.5 4.2 5.3Z\" fill=\"currentColor\" stroke=\"currentColor\" stroke-linejoin=\"round\"/><circle cx=\"11.6\" cy=\"3.9\" r=\"1.9\" fill=\"currentColor\" opacity=\".6\"/>",
	film: `<rect x="1.5" y="2" width="13" height="12" rx="2" fill="currentColor"/><path d="M4.5 2v12M11.5 2v12M1.5 5.5h3M1.5 8h3M1.5 10.5h3M11.5 5.5h3M11.5 8h3M11.5 10.5h3" ${V}/>`,
	document: `<path d="M3.5 2h5.4l3.6 3.6V14H3.5Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/><path d="M8.9 2v3.6h3.6" fill="none" ${V}/><path d="M5.6 8.4h4.8M5.6 10.9h4.8" ${V} stroke-linecap="round"/>`,
	music: "<path d=\"M6.2 11.6V3.4l7.3-1.8v8.2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><ellipse cx=\"4.3\" cy=\"11.8\" rx=\"2.4\" ry=\"1.9\" fill=\"currentColor\"/><ellipse cx=\"11.6\" cy=\"10\" rx=\"2.4\" ry=\"1.9\" fill=\"currentColor\"/>",
	gear: "<circle cx=\"8\" cy=\"8\" r=\"5.4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.6\" stroke-dasharray=\"2.12 2.12\"/><circle cx=\"8\" cy=\"8\" r=\"3.7\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\"/>",
	box: `<path d="M8 1.3 14.2 4.7v6.6L8 14.7 1.8 11.3V4.7Z" fill="currentColor" opacity=".6"/><path d="M8 1.3 14.2 4.7 8 8.1 1.8 4.7Z" fill="currentColor"/><path d="M8 8.1v6.6" ${V}/>`,
	trash: `<path d="M2.4 4h11.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M6 3.8V2.4h4v1.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M3.7 5.5h8.6l-.7 7.9a1.3 1.3 0 0 1-1.3 1.1H5.7a1.3 1.3 0 0 1-1.3-1.1Z" fill="currentColor"/><path d="M6.6 7.6v4.6M9.4 7.6v4.6" ${V} stroke-linecap="round"/>`,
	folder: `<path d="M1.5 4a1.5 1.5 0 0 1 1.5-1.5h3.2l1.6 1.8H13A1.5 1.5 0 0 1 14.5 5.8v6.7A1.5 1.5 0 0 1 13 14H3a1.5 1.5 0 0 1-1.5-1.5Z" fill="currentColor"/><path d="M1.5 6.5h13" ${V}/>`,
	cpu: `<rect x="3.5" y="3.5" width="9" height="9" rx="1.8" fill="currentColor"/><rect x="6" y="6" width="4" height="4" rx=".8" fill="none" ${V}/><path d="M6 1.5v2M10 1.5v2M6 12.5v2M10 12.5v2M1.5 6h2M1.5 10h2M12.5 6h2M12.5 10h2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>`,
	memory: `<rect x="1.5" y="4" width="13" height="7" rx="1.5" fill="currentColor"/><path d="M4.5 6.2v2.6M7 6.2v2.6M9.5 6.2v2.6M12 6.2v2.6" ${V} stroke-linecap="round"/><path d="M3.5 11v2M6.5 11v2M9.5 11v2M12.5 11v2" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>`,
	bolt: "<path d=\"M9.3 1.2 3 9.1h4.5l-.9 5.7L13 6.9H8.4Z\" fill=\"currentColor\" stroke=\"currentColor\" stroke-width=\".6\" stroke-linejoin=\"round\"/>",
	wifi: `<path d="M1.8 6.2a9 9 0 0 1 12.4 0M4 8.6a5.8 5.8 0 0 1 8 0M6.2 11a2.6 2.6 0 0 1 3.6 0" ${H}/><circle cx="8" cy="13.1" r="1.1" fill="currentColor"/>`,
	cloud: "<path d=\"M4.6 13a3.4 3.4 0 0 1-.4-6.8 4.3 4.3 0 0 1 8.2 1A2.9 2.9 0 0 1 12 13Z\" fill=\"currentColor\"/>",
	globe: `<circle cx="8" cy="8" r="6.3" ${H}/><path d="M1.8 8h12.4M8 1.7c-3.3 3.5-3.3 9.1 0 12.6M8 1.7c3.3 3.5 3.3 9.1 0 12.6" ${H} stroke-width="1.2"/>`,
	bell: `<path d="M3.2 11.2V7.4a4.8 4.8 0 0 1 9.6 0v3.8l1.2 1.4H2Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/><path d="M6.4 13.9a1.7 1.7 0 0 0 3.2 0" ${H}/>`,
	lock: `<rect x="2.8" y="7" width="10.4" height="7.5" rx="1.8" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 6 0v2" ${H}/><path d="M8 9.8v1.8" ${V} stroke-width="1.5" stroke-linecap="round"/>`,
	user: "<circle cx=\"8\" cy=\"5\" r=\"3\" fill=\"currentColor\"/><path d=\"M2.3 14.5a5.7 5.7 0 0 1 11.4 0Z\" fill=\"currentColor\" opacity=\".7\"/>",
	sparkle: "<path d=\"M8 1.2c.5 3.3 1.5 4.3 4.8 4.8-3.3.5-4.3 1.5-4.8 4.8-.5-3.3-1.5-4.3-4.8-4.8 3.3-.5 4.3-1.5 4.8-4.8Z\" fill=\"currentColor\"/><path d=\"M12.6 10.4c.2 1.5.7 2 2.2 2.2-1.5.2-2 .7-2.2 2.2-.2-1.5-.7-2-2.2-2.2 1.5-.2 2-.7 2.2-2.2Z\" fill=\"currentColor\" opacity=\".6\"/>",
	moon: "<path d=\"M13.6 10.2A6 6 0 0 1 5.8 2.4a6 6 0 1 0 7.8 7.8Z\" fill=\"currentColor\"/>",
	clock: `<circle cx="8" cy="8" r="6.3" fill="currentColor"/><path d="M8 4.6V8l2.3 1.6" ${V} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
	download: `<path d="M8 2v8.2M4.6 7 8 10.4 11.4 7M2.5 13.5h11" ${H}/>`,
	upload: `<path d="M8 10.5V2.3M4.6 5.5 8 2.1l3.4 3.4M2.5 13.5h11" ${H}/>`,
	check: "<path d=\"M3 8.6 6.4 11.9 13 4.6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
	x: `<path d="M4 4l8 8M12 4l-8 8" ${H} stroke-width="1.6"/>`,
	plus: `<path d="M8 3v10M3 8h10" ${H} stroke-width="1.6"/>`,
	minus: `<path d="M3 8h10" ${H} stroke-width="1.6"/>`,
	search: `<circle cx="7" cy="7" r="4.6" ${H}/><path d="m10.4 10.4 3.6 3.6" ${H}/>`,
	"chevron-right": `<path d="m6 3.5 4.5 4.5L6 12.5" ${H} stroke-width="1.6"/>`,
	"chevron-down": `<path d="M3.5 6 8 10.5 12.5 6" ${H} stroke-width="1.6"/>`,
	"arrow-up-right": `<path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6" ${H}/>`,
	rescan: `<path d="M13.1 6.3A5.3 5.3 0 0 0 3.5 4.7M2.9 9.7a5.3 5.3 0 0 0 9.6 1.6" ${H} stroke-width="1.4"/><path d="M3.1 1.9v3h3M12.9 14.1v-3h-3" ${H} stroke-width="1.4"/>`,
	info: `<circle cx="8" cy="8" r="6.3" fill="currentColor"/><path d="M8 7.3v3.9" ${V} stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="5" r="1" fill="#121214" fill-opacity=".6"/>`,
	warning: `<path d="M8 1.8 15 14H1Z" fill="currentColor" stroke="currentColor" stroke-linejoin="round"/><path d="M8 6.2v3.6" ${V} stroke-width="1.6" stroke-linecap="round"/><circle cx="8" cy="11.8" r="1" fill="#121214" fill-opacity=".6"/>`,
	play: "<path d=\"M4.5 2.6v10.8a.8.8 0 0 0 1.2.7l8.6-5.4a.8.8 0 0 0 0-1.4L5.7 1.9a.8.8 0 0 0-1.2.7Z\" fill=\"currentColor\"/>",
	pause: "<rect x=\"3.5\" y=\"2.5\" width=\"3.2\" height=\"11\" rx=\"1\" fill=\"currentColor\"/><rect x=\"9.3\" y=\"2.5\" width=\"3.2\" height=\"11\" rx=\"1\" fill=\"currentColor\"/>"
}, te = Object.keys(ee);
function ne({ name: e, size: t = 16, color: n, className: r, style: i, label: a }) {
	return /* @__PURE__ */ d("svg", {
		viewBox: "0 0 16 16",
		width: t,
		height: t,
		className: r ? `dl-icon ${r}` : "dl-icon",
		style: n ? {
			color: h(n),
			...i
		} : i,
		role: a ? "img" : void 0,
		"aria-label": a,
		"aria-hidden": !a || void 0,
		focusable: "false",
		dangerouslySetInnerHTML: { __html: ee[e] }
	});
}
// src/lib/engine/buffer.ts
var U = class {
	canvas = document.createElement("canvas");
	ctx;
	image = null;
	px = /* @__PURE__ */ new Uint32Array();
	w = 0;
	h = 0;
	dpr = 1;
	minRow = Infinity;
	maxRow = -1;
	constructor() {
		let e = this.canvas.getContext("2d");
		if (!e) throw Error("dotlight: 2D canvas is not available");
		this.ctx = e;
	}
	resize(e, t, n) {
		let r = Math.max(1, Math.round(e * n)), i = Math.max(1, Math.round(t * n));
		(r !== this.w || i !== this.h || n !== this.dpr) && (this.w = r, this.h = i, this.dpr = n, this.canvas.width = r, this.canvas.height = i, this.image = this.ctx.createImageData(r, i), this.px = new Uint32Array(this.image.data.buffer), this.minRow = Infinity, this.maxRow = -1);
	}
	staleMin = Infinity;
	staleMax = -1;
	clear() {
		this.maxRow < 0 || (this.px.fill(0, this.minRow * this.w, (this.maxRow + 1) * this.w), this.staleMin = Math.min(this.staleMin, this.minRow), this.staleMax = Math.max(this.staleMax, this.maxRow), this.minRow = Infinity, this.maxRow = -1);
	}
	dot(e, t, n, r, i, a = 0) {
		let o = i <= 0 ? 0 : i >= 1 ? 1 : i, s = a <= 0 ? 0 : a >= 1 ? 1 : a, c = s + o * (1 - s);
		if (c < .004) return;
		let l = o * (1 - s) / c, u = s / c, d = 255 * u + r[0] * l | 0, f = 255 * u + r[1] * l | 0, p = 255 * u + r[2] * l | 0, m = (c * 255 | 0) << 24 | p << 16 | f << 8 | d, h = this.dpr, g = Math.max(1, Math.round(n * h - .01)), _ = Math.round(e * h), v = Math.round(t * h), y = _ + g, b = v + g;
		if (_ < 0 && (_ = 0), v < 0 && (v = 0), y > this.w && (y = this.w), b > this.h && (b = this.h), _ >= y || v >= b) return;
		let x = this.px, S = this.w;
		for (let e = v; e < b; e++) x.fill(m >>> 0, e * S + _, e * S + y);
		v < this.minRow && (this.minRow = v), b - 1 > this.maxRow && (this.maxRow = b - 1);
	}
	flush(e) {
		if (!this.image) return;
		let t = Math.min(this.minRow, this.staleMin), n = Math.max(this.maxRow, this.staleMax);
		n >= t && this.ctx.putImageData(this.image, 0, 0, 0, t, this.w, n - t + 1), this.staleMin = Infinity, this.staleMax = -1, this.maxRow >= 0 && e.drawImage(this.canvas, 0, 0, this.w / this.dpr, this.h / this.dpr);
	}
}, W = [
	255,
	255,
	255
], re = /* @__PURE__ */ new Map();
function G(e) {
	let t = re.get(e);
	if (t) return t;
	let n = e.startsWith("#") ? e.slice(1) : e;
	n.length === 3 && (n = [...n].map((e) => e + e).join(""));
	let r = parseInt(n, 16);
	return t = n.length === 6 && Number.isFinite(r) ? [
		r >> 16 & 255,
		r >> 8 & 255,
		r & 255
	] : W, re.set(e, t), t;
}
function ie(e, t, n) {
	return [
		Math.round(e[0] + (t[0] - e[0]) * n),
		Math.round(e[1] + (t[1] - e[1]) * n),
		Math.round(e[2] + (t[2] - e[2]) * n)
	];
}
function ae(e) {
	return `rgb(${e[0]},${e[1]},${e[2]})`;
}
// src/lib/engine/grid.ts
function oe(e, t, n, r, i, a) {
	a && (n = se(n, a), r = Math.max(n + 1 / a, se(r, a)));
	let o = Math.max(0, e - i * 2), s = Math.max(0, t - i * 2), c = o >= n ? Math.floor((o - n) / r) + 1 : 0, l = s >= n ? Math.floor((s - n) / r) + 1 : 0, u = c ? (c - 1) * r + n : 0, d = l ? (l - 1) * r + n : 0, f = i + (o - u) / 2, p = i + (s - d) / 2;
	return a && (f = Math.round(f * a) / a, p = Math.round(p * a) / a), {
		cols: c,
		rows: l,
		dot: n,
		pitch: r,
		x0: f,
		y0: p
	};
}
function se(e, t) {
	return Math.max(1, Math.round(e * t - .01)) / t;
}
// src/lib/engine/noise.ts
function ce(e, t, n, r) {
	let i = Math.imul(e, 668265261) ^ Math.imul(t + 1013904242, 374761393) ^ Math.imul(n + 1540483477, 2654435761) ^ Math.imul(r, 2246822519);
	return i = Math.imul(i ^ i >>> 15, 739982445), i = Math.imul(i ^ i >>> 12, 695872825), i ^= i >>> 15, (i >>> 0) / 4294967296;
}
function K(e) {
	let t = 2166136261;
	for (let n = 0; n < e.length; n++) t = Math.imul(t ^ e.charCodeAt(n), 16777619);
	return (t >>> 0) % 1e5 + 1;
}
var le = {
	lit: 0,
	twinkle: 1,
	sparkle: 0
};
function ue(e, t, n, r, i, a = .014) {
	let o = ce(e, t, n, 1), s = r * .45 + o * 9, c = Math.floor(s), l = s - c, u = +(ce(e, t, n, c + 11) < i);
	return le.lit = u + (+(ce(e, t, n, c + 12) < i) - u) * l * l * (3 - 2 * l), le.twinkle = .78 + .22 * Math.sin(r * 2.6 + o * 40), le.sparkle = ce(e, t, n, c + 31) < a ? Math.sin(Math.PI * l) : 0, le;
}
function de(e) {
	return Array.from({ length: e }, (t, n) => {
		let r = e > 1 ? n / (e - 1) : 0;
		return .035 + .64 * r ** 5 + .4 * (1 - r) ** 7;
	});
}
// src/lib/engine/particles.ts
var fe = class {
	max;
	list = [];
	constructor(e = 1600) {
		this.max = e;
	}
	get count() {
		return this.list.length;
	}
	emit(e) {
		return this.list.length >= this.max ? !1 : (this.list.push({
			...e,
			age: 0
		}), !0);
	}
	step(e, t = 70, n = 1.6) {
		let r = Math.exp(-e * n), i = 0;
		for (let n of this.list) n.age += e, n.age >= n.life || (n.vx *= r, n.vy = n.vy * r - t * e, n.x += n.vx * e, n.y += n.vy * e, this.list[i++] = n);
		this.list.length = i;
	}
	draw(e) {
		for (let t of this.list) {
			let n = t.age / t.life;
			e.globalAlpha = (1 - n) * (1 - n) * Math.min(1, t.age * 12), e.fillStyle = t.css, e.fillRect(t.x - t.size / 2, t.y - t.size / 2, t.size, t.size);
		}
		e.globalAlpha = 1;
	}
	extend(e) {
		if (!this.list.length) return;
		let t = e.x, n = e.y, r = e.x + e.w, i = e.y + e.h;
		for (let e of this.list) {
			let a = e.size;
			e.x - a < t && (t = e.x - a), e.y - a < n && (n = e.y - a), e.x + a > r && (r = e.x + a), e.y + a > i && (i = e.y + a);
		}
		e.x = t, e.y = n, e.w = r - t, e.h = i - n;
	}
	clear() {
		this.list.length = 0;
	}
}, pe = class {
	shown = /* @__PURE__ */ new Map();
	emphasis = /* @__PURE__ */ new Map();
	heat = /* @__PURE__ */ new Map();
	particles = new fe();
	dots = new U();
	slots = [];
	rows = 0;
	density = [];
	usedX = 0;
	scanGlow = 0;
	settling = !0;
	segmentAt(e) {
		for (let t of this.slots) if (e >= t.x0 && e < t.x1) return t.id;
		return null;
	}
	shownValue(e) {
		return this.shown.get(e) ?? 0;
	}
	frame(e, t, n, r) {
		let i = e.width, a = e.height;
		if (i <= 0 || a <= 0) return !1;
		let o = Math.min(4.5, Math.max(2, a * .055)), s = oe(i, a, t.dot, t.dot + t.gap, o, e.dpr);
		s.rows !== this.rows && (this.rows = s.rows, this.density = de(s.rows));
		let c = t.motion ? n : 0;
		this.layout(t, s, i, r), t.motion && t.dissolve && this.shed(s, a, r), t.motion || this.particles.clear(), this.particles.step(r, 70 * Math.sqrt(Math.min(1, a / 84)));
		let l = e.begin(), u = Math.min(t.radius, a / 2);
		this.drawShell(l, i, a, u), this.dots.resize(i, a, e.dpr), this.dots.clear(), t.indeterminate ? this.drawComet(s, t, c, i) : this.drawCells(s, t, c), this.dots.flush(l), this.drawScanFront(l, a, u), this.particles.draw(l);
		let d = {
			x: 0,
			y: 0,
			w: i,
			h: a
		};
		return this.particles.extend(d), e.end(t.glow, d), this.settling || this.particles.count > 0 || t.indeterminate || t.scanning && t.motion;
	}
	layout(e, t, n, r) {
		let i = e.transition > 0 ? 1 - Math.exp(-r * 4 / e.transition) : 1, a = 1 - Math.exp(-r * 12), o = e.max > 0 ? e.max : 1, s = [], c = 0, l = !1;
		for (let u of e.segments) {
			let d = this.shown.get(u.id) ?? 0, f = Math.max(0, u.value), p = d + (f - d) * i;
			Math.abs(f - p) < o * 1e-5 ? p = f : l = !0, this.shown.set(u.id, p);
			let m = Math.min(n, c / o * n);
			c += p;
			let h = Math.min(n, c / o * n), g = Math.max(0, (d - p) / o * n), _ = this.heat.get(u.id) ?? 0, v = +(g > .01), y = _ + (v - _) * (1 - Math.exp(-r * (v ? 10 : 3)));
			this.heat.set(u.id, y);
			let b = e.focus === null ? 1 : e.focus === u.id ? 1.3 : .3, x = this.emphasis.get(u.id) ?? 1, S = x + (b - x) * a;
			Math.abs(b - S) < .003 ? S = b : l = !0, y > .01 && (l = !0), this.emphasis.set(u.id, S);
			let C = G(u.color);
			s.push({
				id: u.id,
				seed: K(u.id),
				rgb: C,
				css: ae(C),
				x0: m,
				x1: h,
				firstCol: Math.max(0, Math.ceil((m - t.x0 - t.dot / 2) / t.pitch)),
				dim: Math.min(1, S),
				boost: Math.max(0, (S - 1) / .3),
				heat: y,
				lost: g
			});
		}
		this.slots = s, this.usedX = Math.min(n, c / o * n);
		let u = e.scanning && !e.indeterminate ? 1 : 0;
		this.scanGlow += (u - this.scanGlow) * (1 - Math.exp(-r * (u ? 6 : 2.2))), Math.abs(u - this.scanGlow) < .005 ? this.scanGlow = u : l = !0, this.settling = l;
	}
	shed(e, t, n) {
		let r = Math.sqrt(Math.min(1, t / 84));
		for (let t of this.slots) {
			if (t.heat < .02 || t.x1 - t.x0 <= .5) continue;
			let i = t.lost / e.pitch * e.rows * 1.1 + n * 70 * t.heat * Math.min(1, e.rows / 12);
			for (; i > 0 && !(i < 1 && Math.random() > i);) {
				--i;
				let n = Math.floor((t.x1 - e.x0 - Math.random() * e.pitch * 5) / e.pitch), a = Math.floor(Math.random() * e.rows), o = ie(t.rgb, W, Math.random() < .35 ? .75 : .15);
				if (!this.particles.emit({
					x: e.x0 + Math.max(0, n) * e.pitch + e.dot / 2,
					y: e.y0 + a * e.pitch + e.dot / 2,
					vx: (Math.random() - .5) * 46 * r,
					vy: -(25 + Math.random() * 120) * r,
					life: .6 + Math.random() * 1.1,
					css: ae(o),
					size: e.dot * (.8 + Math.random() * .5)
				})) return;
			}
		}
	}
	drawShell(e, t, n, r) {
		e.lineWidth = 1, e.strokeStyle = "rgba(255,255,255,0.075)", e.beginPath(), e.roundRect(.5, .5, t - 1, n - 1, r), e.stroke();
		let i = this.usedX;
		if (i < 1) return;
		let a = Math.min(r, i / 2), o = n < 30 ? 1.25 : 1.5;
		for (let t of this.slots) t.x1 - t.x0 < .01 || (e.save(), e.beginPath(), e.rect(t.x0, -4, t.x1 - t.x0, n + 8), e.clip(), e.beginPath(), e.roundRect(o / 2, o / 2, i - o, n - o, a), e.fillStyle = t.css, e.globalAlpha = .07 * t.dim + .1 * t.boost, e.fill(), e.lineWidth = o, e.strokeStyle = t.css, e.globalAlpha = .25 + .7 * t.dim, e.stroke(), e.restore());
		let s = this.slots.filter((e) => e.x1 - e.x0 >= .01);
		e.lineWidth = 1, e.strokeStyle = "#fff";
		for (let t = 0; t < s.length - 1; t++) {
			let r = s[t], i = s[t + 1];
			e.globalAlpha = .12 + .26 * Math.max(r.dim, i.dim), e.beginPath(), e.moveTo(r.x1, 1.5), e.lineTo(r.x1, n - 1.5), e.stroke();
		}
		e.globalAlpha = 1;
	}
	drawCells(e, t, n) {
		let { slots: r, usedX: i, density: a, dots: o } = this, s = 0;
		for (let c = 0; c < e.cols; c++) {
			let l = e.x0 + c * e.pitch, u = l + e.dot / 2;
			for (; s < r.length && u >= r[s].x1;) s++;
			let d = s < r.length && u >= r[s].x0 ? r[s] : null;
			if (!d) {
				if (!t.track) continue;
				for (let t = 0; t < e.rows; t++) o.dot(l, e.y0 + t * e.pitch, e.dot, W, .05);
				continue;
			}
			let f = c - d.firstCol, p = this.scanGlow > .001 ? this.scanGlow * Math.exp(-(i - u) / 46) : 0, m = d.heat > .001 ? d.heat * Math.exp(-(d.x1 - u) / 20) : 0, h = .22 * d.boost + .75 * p + .5 * m, g = Math.max(d.dim, p, m);
			for (let t = 0; t < e.rows; t++) {
				let r = ue(d.seed, f, t, n, a[t] + h), i = (.17 + .1 * d.boost) * d.dim + r.lit * r.twinkle * (.8 * d.dim + .2 * d.boost), s = Math.min(1, p * (.25 + .7 * r.lit) + m * (.2 + .7 * r.lit) * r.twinkle + r.sparkle * .9);
				o.dot(l, e.y0 + t * e.pitch, e.dot, d.rgb, i, s > .03 ? s * g : 0);
			}
		}
	}
	drawComet(e, t, n, r) {
		let i = G(t.segments[0]?.color ?? "#3d8bff"), a = Math.max(40, r * .28), o = t.motion ? n * .55 % 1 * (r + a * 2) - a : r / 2;
		for (let t = 0; t < e.cols; t++) {
			let r = e.x0 + t * e.pitch, s = Math.exp(-(((r - o) / (a * .45)) ** 2));
			for (let a = 0; a < e.rows; a++) {
				let o = ue(7, t, a, n, .25 + s * .7), c = s * s * o.lit * .6;
				this.dots.dot(r, e.y0 + a * e.pitch, e.dot, i, .06 + s * (.15 + o.lit * o.twinkle * .8), c > .03 ? c : 0);
			}
		}
	}
	drawScanFront(e, t, n) {
		let r = this.scanGlow, i = this.usedX;
		if (r < .01 || i < 1) return;
		let a = e.createLinearGradient(i - 70, 0, i + 6, 0);
		a.addColorStop(0, "rgba(255,255,255,0)"), a.addColorStop(.85, `rgba(255,255,255,${.32 * r})`), a.addColorStop(1, "rgba(255,255,255,0)"), e.save(), e.beginPath(), e.roundRect(.75, .75, i - 1.5, t - 1.5, Math.min(n, i / 2)), e.clip(), e.globalCompositeOperation = "lighter", e.fillStyle = a, e.fillRect(Math.max(0, i - 70), 0, 76, t), e.restore();
	}
}, me = class {
	dots = new U();
	shown = [];
	emphasis = [];
	bars = [];
	born = -1;
	barAt(e) {
		let t = this.bars.findIndex((t) => e >= t.x0 && e < t.x1);
		return t < 0 ? null : t;
	}
	barCenter(e) {
		let t = this.bars[e];
		return t ? (t.x0 + t.x1) / 2 : null;
	}
	frame(e, t, n, r) {
		let i = e.width, a = e.height, o = e.begin(), s = t.data.length, c = oe(i, a, t.dot, t.dot + t.gap, 0, e.dpr);
		if (!s || !c.cols || !c.rows) return e.end(), !1;
		this.born < 0 && (this.born = n);
		let l = t.motion && n - this.born < .7, u = Math.max(1, Math.floor(c.cols / s)), d = u >= 3 ? u - 1 : u, f = Math.floor((c.cols - u * s) / 2), p = t.max > 0 ? t.max : 1, m = 1 - Math.exp(-r * 6), h = 1 - Math.exp(-r * 12), g = G(t.color), _ = this.dots;
		_.resize(i, a, e.dpr), _.clear(), this.shown.length = s, this.emphasis.length = s, this.bars = [];
		for (let e = 0; e < s; e++) {
			let r = Math.min(1, Math.max(0, (t.data[e] ?? 0) / p)), i = e / s * .6, a = this.shown[e] ?? 0;
			t.motion ? n - this.born >= i ? this.shown[e] = a + (r - a) * m : this.shown[e] = a : this.shown[e] = r, Math.abs(r - this.shown[e]) < 1e-4 ? this.shown[e] = r : l = !0;
			let o = t.focus === null ? 1 : t.focus === e ? 1.3 : .35, v = (this.emphasis[e] ?? 1) + (o - (this.emphasis[e] ?? 1)) * h;
			Math.abs(o - v) < .003 ? v = o : l = !0, this.emphasis[e] = v;
			let y = Math.min(1, v), b = Math.max(0, (v - 1) / .3), x = .75 * y + .25 * b + .25, S = f + e * u;
			this.bars.push({
				x0: c.x0 + S * c.pitch - t.gap / 2,
				x1: c.x0 + (S + u) * c.pitch - t.gap / 2
			});
			let C = (this.shown[e] ?? 0) * c.rows, w = Math.floor(C), T = C - w, E = Math.max(0, Math.ceil(C) - 1);
			for (let r = 0; r < d; r++) {
				let i = c.x0 + (S + r) * c.pitch;
				for (let a = 0; a < c.rows; a++) {
					let o = c.y0 + (c.rows - 1 - a) * c.pitch, s = a < w ? 1 : a === w ? T : 0;
					if (s <= 0) {
						_.dot(i, o, c.dot, W, .045);
						continue;
					}
					let l = ue(e + 1, r, a, t.motion ? n : 0, .55 + .3 * b), u = (a === E ? .6 : 0) + l.sparkle * .8;
					_.dot(i, o, c.dot, g, s * (.35 + .5 * l.lit * l.twinkle) * x, u > .03 ? Math.min(1, u) * s * y : 0);
				}
			}
		}
		return _.flush(o), e.end(t.glow), l;
	}
}, he = class {
	dots = new U();
	born = -1;
	cellAt(e, t, n) {
		let r = n.cell + n.gap, i = Math.floor(e / r), a = Math.floor(t / r);
		if (e - i * r > n.cell || t - a * r > n.cell) return null;
		let o = n.data[i];
		return !o || a < 0 || a >= o.length ? null : [i, a];
	}
	frame(e, t, n) {
		let r = e.begin();
		this.born < 0 && (this.born = n);
		let i = t.cell + t.gap, a = (t.cell - 1) / 2, o = G(t.color), s = t.motion ? (n - this.born) * Math.max(700, t.data.length * i / .9) : Infinity, c = this.dots;
		c.resize(e.width, e.height, e.dpr), c.clear();
		for (let e = 0; e < t.data.length; e++) {
			let r = e * i;
			if (r > s) break;
			let l = Number.isFinite(s) ? Math.exp(-(s - r) / 36) : 0, u = t.data[e];
			for (let s = 0; s < u.length; s++) {
				let d = s * i, f = Math.min(1, Math.max(0, u[s] ?? 0)), p = t.focus !== null && t.focus[0] === e && t.focus[1] === s, m = t.motion && f > .55 ? .82 + .18 * Math.sin(n * 2.4 + ce(e, s, 5, 0) * 40) : 1;
				for (let t = 0; t < 4; t++) {
					let n = r + (t & 1) * (a + 1), i = d + (t >> 1) * (a + 1), u = f > 0 && ce(e, s, t, 9) < f * 1.1 + .05, h = l > .03 && (u || f === 0) ? l * (u ? .7 : .15) : 0;
					u ? c.dot(n, i, a, o, Math.min(1, (.3 + .7 * f) * m + (p ? .3 : 0)), h) : f > 0 ? c.dot(n, i, a, o, .14, h) : c.dot(n, i, a, W, .05, h);
				}
			}
		}
		if (c.flush(r), t.focus) {
			let [e, n] = t.focus;
			r.globalAlpha = .85, r.strokeStyle = "#fff", r.lineWidth = 1, r.strokeRect(e * i - 1.5, n * i - 1.5, t.cell + 3, t.cell + 3), r.globalAlpha = 1;
		}
		return e.end(t.glow), s < t.data.length * i + 200;
	}
}, ge = class {
	dots = new U();
	shown = 0;
	speed = 0;
	frame(e, t, n, r) {
		let i = e.width, a = e.height, o = e.begin(), s = Math.min(1, Math.max(0, t.value)), c = this.shown;
		this.shown = t.motion ? c + (s - c) * (1 - Math.exp(-r * 4)) : s, Math.abs(s - this.shown) < 1e-4 && (this.shown = s);
		let l = r > 0 ? Math.abs(this.shown - c) / r : 0;
		this.speed += (l - this.speed) * (1 - Math.exp(-r * 8));
		let u = t.dot + t.gap, d = i / 2, f = a / 2, p = Math.min(i, a) / 2 - t.dot, m = Math.min(360, Math.max(10, t.arc)) * Math.PI / 180, h = t.arc >= 360, g = h ? -Math.PI / 2 : -Math.PI / 2 - m / 2, _ = G(t.color), v = t.motion ? n : 0, y = Math.min(1, this.speed * 4), b = this.dots;
		b.resize(i, a, e.dpr), b.clear();
		for (let e = 0; e < t.rings; e++) {
			let n = p - e * u;
			if (n < u * 1.5) break;
			let r = n * m, i = Math.max(8, Math.floor(r / u));
			for (let a = 0; a < i; a++) {
				let o = h ? a / i : a / (i - 1), s = g + o * m, c = d + n * Math.cos(s) - t.dot / 2, l = f + n * Math.sin(s) - t.dot / 2, u = Math.min(1, Math.max(0, (this.shown - o) * i + .5));
				if (u <= 0) {
					b.dot(c, l, t.dot, W, .055);
					continue;
				}
				let p = ue(e + 3, a, e, v, .6), x = (this.shown - o) * r, S = (x >= 0 ? Math.exp(-x / (8 + 20 * y)) : 0) * (.45 + .4 * y) + p.sparkle * .7;
				b.dot(c, l, t.dot, _, u * (.45 + .5 * p.lit * p.twinkle), S > .03 ? Math.min(1, S) * u : 0);
			}
		}
		return b.flush(o), e.end(t.glow), this.shown !== s || this.speed > .002;
	}
};
// src/lib/components/dots.tsx
function _e({ segments: e, max: t, height: n = 84, scanning: r = !1, dissolve: i = !0, transition: a = .6, focus: c, onFocusChange: l, radius: u = 10, dot: p = 2.5, gap: m = 1.75, glow: g = 1, track: _ = !0, className: y, style: x, children: S, "aria-label": C }) {
	let w = M(), T = v(), E = s(null);
	E.current ??= new pe();
	let D = s(null), O = o(() => e.map((e) => ({
		id: e.id,
		value: e.value,
		color: h(e.color)
	})), [e]), k = t ?? Math.max(1e-9, O.reduce((e, t) => e + t.value, 0)), A = c === void 0 ? T?.focus ?? null : c, { boxRef: j, canvasRef: N, canvasStyle: P } = R((e, t, n) => E.current.frame(e, {
		segments: O,
		max: k,
		focus: A,
		scanning: r,
		dissolve: i,
		indeterminate: !1,
		motion: !w,
		radius: u,
		dot: p,
		gap: m,
		transition: w ? 0 : a,
		track: _,
		glow: g
	}, t, n), b(18, Math.round(Math.min(96, Math.max(28, n * 1.15))))), F = (e) => {
		if (e === D.current) return;
		let t = c === void 0 ? T : null;
		D.current && t?.leave(D.current), D.current = e, e && t?.enter(e), l?.(e);
	};
	return /* @__PURE__ */ f("div", {
		ref: j,
		className: z("dl-dotbar", y),
		style: {
			height: n,
			...x
		},
		role: "img",
		"aria-label": C,
		onPointerMove: (e) => F(E.current.segmentAt(e.clientX - e.currentTarget.getBoundingClientRect().left)),
		onPointerLeave: () => F(null),
		children: [/* @__PURE__ */ d("canvas", {
			ref: N,
			style: P
		}), S]
	});
}
function ve({ value: e = 0, indeterminate: t = !1, color: n = "blue", height: r = 14, scanning: i = !1, dissolve: a = !1, glow: c = 1, className: l, style: u, "aria-label": f }) {
	let p = M(), m = s(null);
	m.current ??= new pe();
	let g = o(() => [{
		id: "progress",
		color: h(n),
		value: t ? 0 : Math.min(1, Math.max(0, e))
	}], [
		n,
		e,
		t
	]), { boxRef: _, canvasRef: v, canvasStyle: y } = R((e, n, o) => m.current.frame(e, {
		segments: g,
		max: 1,
		focus: null,
		scanning: i,
		dissolve: a,
		indeterminate: t,
		motion: !p,
		radius: r / 2,
		dot: r < 12 ? 1.75 : 2,
		gap: r < 12 ? 1.25 : 1.5,
		transition: p ? 0 : .5,
		track: !0,
		glow: c
	}, n, o), b(14, 40));
	return /* @__PURE__ */ d("div", {
		ref: _,
		className: z("dl-dotprogress", l),
		style: {
			height: r,
			...u
		},
		role: "progressbar",
		"aria-label": f,
		"aria-valuemin": 0,
		"aria-valuemax": 100,
		"aria-valuenow": t ? void 0 : Math.round(e * 100),
		children: /* @__PURE__ */ d("canvas", {
			ref: v,
			style: y
		})
	});
}
function ye({ value: e, onChange: t, min: n = 0, max: r = 100, step: i = 1, color: a = "blue", height: s = 26, disabled: c = !1, dissolve: l = !1, className: u, style: p, "aria-label": m }) {
	let h = r > n ? (Math.min(r, Math.max(n, e)) - n) / (r - n) : 0, g = o(() => [{
		id: "value",
		color: a,
		value: h
	}], [a, h]);
	return /* @__PURE__ */ f(_e, {
		segments: g,
		max: 1,
		height: s,
		radius: 8,
		dot: 2,
		gap: 1.5,
		transition: .12,
		dissolve: l,
		focus: null,
		className: z("dl-dotslider", c && "is-disabled", u),
		style: B(a, p),
		children: [/* @__PURE__ */ d("span", {
			className: "dl-dotslider__thumb",
			style: { left: `${h * 100}%` },
			"aria-hidden": !0
		}), /* @__PURE__ */ d("input", {
			className: "dl-dotslider__input",
			type: "range",
			min: n,
			max: r,
			step: i,
			value: e,
			disabled: c,
			"aria-label": m,
			onChange: (e) => t(Number(e.currentTarget.value))
		})]
	});
}
function be({ data: e, max: t, color: n = "teal", height: r = 120, dot: i = 2.5, gap: a = 1.75, glow: o = 1, focus: l, onFocusChange: u, tooltip: p, className: m, style: g, "aria-label": _ }) {
	let v = M(), y = s(null);
	y.current ??= new me();
	let [x, S] = c(null), C = l === void 0 ? x : l, w = t ?? Math.max(1e-9, ...e), T = h(n), { boxRef: E, canvasRef: D, canvasStyle: O } = R((t, n, r) => y.current.frame(t, {
		data: e,
		max: w,
		color: T,
		focus: C,
		motion: !v,
		dot: i,
		gap: a,
		glow: o
	}, n, r), b(16)), k = (e) => {
		e !== x && (S(e), u?.(e));
	}, A = C === null ? null : y.current.barCenter(C), j = C === null ? void 0 : e[C];
	return /* @__PURE__ */ f("div", {
		ref: E,
		className: z("dl-dotchart", m),
		style: {
			height: r,
			...g
		},
		role: "img",
		"aria-label": _,
		onPointerMove: (e) => k(y.current.barAt(e.clientX - e.currentTarget.getBoundingClientRect().left)),
		onPointerLeave: () => k(null),
		children: [/* @__PURE__ */ d("canvas", {
			ref: D,
			style: O
		}), p && C !== null && A !== null && j !== void 0 && /* @__PURE__ */ d("div", {
			className: "dl-dotchart__tip",
			style: { left: A },
			children: p(C, j)
		})]
	});
}
function xe({ value: e, color: t = "violet", size: n = 120, rings: r = 3, arc: i = 360, dot: a = 2.5, gap: o = 1.9, glow: c = 1, children: l, className: u, style: p, "aria-label": m }) {
	let g = M(), _ = s(null);
	_.current ??= new ge();
	let v = h(t), { boxRef: y, canvasRef: x, canvasStyle: S } = R((t, n, s) => _.current.frame(t, {
		value: e,
		color: v,
		rings: r,
		arc: i,
		motion: !g,
		dot: a,
		gap: o,
		glow: c
	}, n, s), b(16));
	return /* @__PURE__ */ f("div", {
		ref: y,
		className: z("dl-dotring", u),
		style: {
			width: n,
			height: n,
			...p
		},
		role: "meter",
		"aria-label": m,
		"aria-valuemin": 0,
		"aria-valuemax": 100,
		"aria-valuenow": Math.round(e * 100),
		children: [/* @__PURE__ */ d("canvas", {
			ref: x,
			style: S
		}), l !== void 0 && /* @__PURE__ */ d("div", {
			className: "dl-dotring__center",
			children: l
		})]
	});
}
function Se({ data: e, color: t = "green", cell: n = 10, gap: r = 3, glow: i = .8, onFocusChange: a, tooltip: o, className: l, style: u, "aria-label": p }) {
	let m = M(), g = s(null);
	g.current ??= new he();
	let [_, v] = c(null), y = h(t), x = Math.max(0, ...e.map((e) => e.length)), S = n + r, { boxRef: C, canvasRef: w, canvasStyle: T } = R((t, a) => g.current.frame(t, {
		data: e,
		color: y,
		cell: n,
		gap: r,
		focus: _,
		motion: !m,
		glow: i
	}, a), b(12)), E = (e) => {
		(e?.[0] !== _?.[0] || e?.[1] !== _?.[1]) && (v(e), a?.(e));
	}, D = _ ? e[_[0]]?.[_[1]] ?? 0 : 0;
	return /* @__PURE__ */ f("div", {
		ref: C,
		className: z("dl-dotheatmap", l),
		style: {
			width: e.length * S - r,
			height: x * S - r,
			...u
		},
		role: "img",
		"aria-label": p,
		onPointerMove: (t) => {
			let i = t.currentTarget.getBoundingClientRect();
			E(g.current.cellAt(t.clientX - i.left, t.clientY - i.top, {
				cell: n,
				gap: r,
				data: e
			}));
		},
		onPointerLeave: () => E(null),
		children: [/* @__PURE__ */ d("canvas", {
			ref: w,
			style: T
		}), o && _ && /* @__PURE__ */ d("div", {
			className: "dl-dotchart__tip",
			style: {
				left: _[0] * S + n / 2,
				top: _[1] * S - 6
			},
			children: o(_[0], _[1], D)
		})]
	});
}
function Ce({ size: e = 14, color: t, className: n, label: r = "Loading" }) {
	return /* @__PURE__ */ d("span", {
		className: z("dl-dotspinner", n),
		style: B(t, {
			width: e,
			height: e
		}),
		role: "status",
		"aria-label": r,
		children: [
			0,
			1,
			2,
			5,
			8,
			7,
			6,
			3,
			4
		].map((e, t) => /* @__PURE__ */ d("i", { style: {
			gridArea: `${Math.floor(e / 3) + 1} / ${e % 3 + 1}`,
			animationDelay: `${t * -.11}s`
		} }, e))
	});
}
// src/lib/engine/scenes/plot.ts
var we = class {
	dots = new U();
	emphasis = /* @__PURE__ */ new Map();
	born = -1;
	frame(e, t, n, r) {
		let i = e.width, a = e.height, o = e.begin(), s = oe(i, a, t.dot, t.dot + t.gap, 0, e.dpr);
		if (!s.cols || !s.rows) return e.end(), !1;
		this.born < 0 && (this.born = n);
		let c = t.motion ? Math.min(1, (n - this.born) / .9) : 1, l = c * (s.cols + 10), u = t.motion ? n : 0, d = this.dots;
		d.resize(i, a, e.dpr), d.clear();
		let f = (e) => Math.round(Math.min(1, Math.max(0, e)) * (s.cols - 1)), p = (e) => Math.round(Math.min(1, Math.max(0, e)) * (s.rows - 1)), m = (e, t, n, r, i = 0) => {
			e < 0 || t < 0 || e >= s.cols || t >= s.rows || d.dot(s.x0 + e * s.pitch, s.y0 + t * s.pitch, s.dot, n, r, i);
		}, h = new Set(t.gridX.map(f)), g = new Set(t.gridY.map(p));
		for (let e = 0; e < s.cols; e++) {
			let t = h.has(e);
			for (let n = 0; n < s.rows; n++) m(e, n, W, t || g.has(n) ? .1 : .04);
		}
		for (let e of t.references) {
			let t = G(e.color);
			if (e.axis === "y") {
				let n = p(e.f);
				for (let e = 0; e < s.cols; e += 2) m(e, n, t, .55);
			} else {
				let n = f(e.f);
				for (let e = 0; e < s.rows; e += 2) m(n, e, t, .55);
			}
		}
		let _ = 1 - Math.exp(-r * 12), v = !1;
		for (let e of t.series) {
			let n = t.focus === null ? 1 : t.focus === e.id ? 1.3 : .25, r = this.emphasis.get(e.id) ?? 1, i = r + (n - r) * _;
			Math.abs(n - i) < .003 ? i = n : v = !0, this.emphasis.set(e.id, i);
		}
		let y = t.focus === null ? t.series : [...t.series.filter((e) => e.id !== t.focus), ...t.series.filter((e) => e.id === t.focus)];
		for (let e of y) {
			let n = this.emphasis.get(e.id) ?? 1, r = Math.min(1, n), i = Math.max(0, (n - 1) / .3), a = G(e.color), o = K(e.id), d = e.points.map((e) => [f(e.fx), p(e.fy)]), h = e.line === "none" ? [] : Te(d, e.line);
			if (e.area && h.length) {
				let e = /* @__PURE__ */ new Map();
				for (let [t, n] of h) e.set(t, Math.min(e.get(t) ?? Infinity, n));
				for (let [t, n] of e) if (!(t > l)) for (let e = n + 1; e < s.rows; e++) {
					let i = ue(o, t, e, u, .22 + .25 * (1 - (e - n) / s.rows));
					m(t, e, a, (.08 + .3 * i.lit * i.twinkle) * r);
				}
			}
			for (let [e, n] of h) {
				if (e > l) continue;
				let s = ue(o, e, n, u, .8), d = t.motion && c < 1 ? Math.exp(-(l - e) / 3) : 0;
				m(e, n, a, (.4 + .45 * s.lit * s.twinkle) * r + .2 * i, d * .8 + s.sparkle * .6 * r);
			}
			if (!e.markers) continue;
			let g = G(t.ringColor);
			e.points.forEach((e, t) => {
				let [n, o] = d[t];
				if (n > l) return;
				let s = Math.max(.3, r), c = e.hot ? .75 : .1 + .2 * i;
				for (let t = -1; t <= 1; t++) for (let i = -1; i <= 1; i++) {
					let l = t === 0 && i === 0;
					m(n + t, o + i, a, s * (l ? 1 : .85), (l ? .55 : c) * Math.max(r, +!!e.hot));
				}
				if (e.ring) for (let e = -3; e <= 3; e++) m(n + e, o - 3, g, .95), m(n + e, o + 3, g, .95), m(n - 3, o + e, g, .95), m(n + 3, o + e, g, .95);
			});
		}
		return d.flush(o), e.end(t.glow), c < 1 || v;
	}
};
function Te(e, t) {
	let n = [], r = (e, t) => {
		let r = t[0] - e[0], i = t[1] - e[1], a = Math.max(Math.abs(r), Math.abs(i), 1);
		for (let t = 0; t <= a; t++) n.push([Math.round(e[0] + r * t / a), Math.round(e[1] + i * t / a)]);
	};
	for (let n = 1; n < e.length; n++) {
		let i = e[n - 1], a = e[n];
		if (t === "step") {
			let e = [a[0], i[1]];
			r(i, e), r(e, a);
		} else r(i, a);
	}
	return n;
}
// src/lib/components/plot.tsx
var Ee = 46, De = 26, Oe = 14, ke = 156;
function Ae({ series: e, x: t, y: n, references: r = [], height: i = 300, endLabels: a = !1, focus: l, onFocusChange: u, tooltip: p, ringColor: m = "blue", dot: g = 2.5, gap: _ = 1.75, glow: v = 1, className: y, style: x, "aria-label": S }) {
	let C = M(), w = s(null);
	w.current ??= new we();
	let [T, E] = c(null), [D, O] = c(null), k = n.label ? 22 : 8, A = De + (t.label ? 16 : 0), j = a ? ke : Oe, N = Math.max(1, i - k - A), P = o(() => je(t), [t]), F = o(() => je(n), [n]), I = o(() => t.ticks ?? Me(t), [t]), L = o(() => n.ticks ?? Me(n), [n]), B = t.format ?? Pe, V = n.format ?? Pe, H = T ? e[T.s]?.id ?? null : null, ee = l === void 0 ? D ?? H : l, te = o(() => e.map((e, t) => ({
		id: e.id,
		color: h(e.color),
		line: e.line ?? "none",
		area: e.area ?? !1,
		markers: e.markers ?? !0,
		points: e.points.map((e, n) => ({
			fx: P(e.x),
			fy: 1 - F(e.y),
			ring: e.ring,
			hot: T !== null && T.s === t && T.i === n
		}))
	})), [
		e,
		P,
		F,
		T
	]), ne = o(() => r.map((e) => ({
		axis: e.axis,
		f: e.axis === "x" ? P(e.value) : 1 - F(e.value),
		color: h(e.color ?? "#ffffff")
	})), [
		r,
		P,
		F
	]), U = o(() => I.map(P), [I, P]), W = o(() => L.map((e) => 1 - F(e)), [L, F]), re = h(m), { boxRef: G, canvasRef: ie, canvasStyle: ae } = R((e, t, n) => w.current.frame(e, {
		series: te,
		gridX: U,
		gridY: W,
		references: ne,
		focus: ee,
		ringColor: re,
		motion: !C,
		dot: g,
		gap: _,
		glow: v
	}, t, n), b(14)), oe = (t) => {
		if (t?.s === T?.s && t?.i === T?.i) return;
		E(t);
		let n = t ? e[t.s]?.id ?? null : null;
		n !== H && u?.(n);
	}, se = (t) => {
		let n = t.currentTarget.getBoundingClientRect(), r = t.clientX - n.left, i = t.clientY - n.top, a = null, o = 256;
		e.forEach((e, t) => {
			e.markers !== !1 && e.points.forEach((e, s) => {
				let c = P(e.x) * n.width - r, l = (1 - F(e.y)) * n.height - i, u = c * c + l * l;
				u < o && (o = u, a = {
					s: t,
					i: s
				});
			});
		}), oe(a);
	}, ce = o(() => {
		if (!a) return [];
		let t = e.filter((e) => e.label && e.points.length).map((e) => ({
			id: e.id,
			label: e.label,
			color: h(e.color),
			y: (1 - F(e.points[e.points.length - 1].y)) * N
		})).sort((e, t) => e.y - t.y);
		for (let e = 1; e < t.length; e++) t[e].y = Math.max(t[e].y, t[e - 1].y + 14);
		let n = t.length ? t[t.length - 1].y - N : 0;
		if (n > 0) for (let e of t) e.y -= n;
		return t;
	}, [
		a,
		e,
		F,
		N
	]), K = T && p ? e[T.s] : void 0, le = K ? K.points[T.i] : void 0;
	return /* @__PURE__ */ f("div", {
		className: z("dl-dotplot", y),
		style: {
			height: i,
			...x
		},
		role: "img",
		"aria-label": S,
		children: [
			n.label && /* @__PURE__ */ d("span", {
				className: "dl-dotplot__ytitle",
				children: n.label
			}),
			L.map((e) => /* @__PURE__ */ d("span", {
				className: "dl-dotplot__ytick",
				style: {
					top: k + (1 - F(e)) * N,
					width: 38
				},
				children: V(e)
			}, `y${e}`)),
			I.map((e) => /* @__PURE__ */ d("span", {
				className: "dl-dotplot__xtick",
				style: {
					left: `calc(${Ee}px + (100% - ${Ee + j}px) * ${P(e)})`,
					top: k + N + 8
				},
				children: B(e)
			}, `x${e}`)),
			t.label && /* @__PURE__ */ d("span", {
				className: "dl-dotplot__xtitle",
				style: {
					left: Ee,
					right: j,
					top: k + N + 24
				},
				children: t.label
			}),
			r.filter((e) => e.label).map((e) => /* @__PURE__ */ d("span", {
				className: "dl-dotplot__reflabel",
				style: e.axis === "y" ? {
					top: k + (1 - F(e.value)) * N - 16,
					right: j + 2
				} : {
					left: `calc(${Ee}px + (100% - ${Ee + j}px) * ${P(e.value)} + 6px)`,
					top: k
				},
				children: e.label
			}, `r${e.axis}${e.value}`)),
			/* @__PURE__ */ f("div", {
				ref: G,
				className: "dl-dotplot__area",
				style: {
					left: Ee,
					right: j,
					top: k,
					height: N
				},
				onPointerMove: se,
				onPointerLeave: () => oe(null),
				children: [/* @__PURE__ */ d("canvas", {
					ref: ie,
					style: ae
				}), K && le && /* @__PURE__ */ d("div", {
					className: "dl-dotchart__tip dl-dotplot__tip",
					style: {
						left: `${P(le.x) * 100}%`,
						top: `${(1 - F(le.y)) * 100}%`
					},
					children: p(le, K)
				})]
			}),
			ce.map((e) => /* @__PURE__ */ d("span", {
				className: z("dl-dotplot__label", ee !== null && ee !== e.id && "is-dimmed"),
				style: {
					top: k + e.y,
					color: e.color,
					right: 0,
					width: 144
				},
				onPointerEnter: () => O(e.id),
				onPointerLeave: () => O(null),
				children: e.label
			}, e.id))
		]
	});
}
function je(e) {
	if (e.log) {
		let t = Math.log10(Math.max(1e-9, e.min)), n = Math.log10(Math.max(e.min * 1.0001, e.max));
		return (e) => Ne((Math.log10(Math.max(1e-9, e)) - t) / (n - t));
	}
	let t = e.max - e.min || 1;
	return (n) => Ne((n - e.min) / t);
}
function Me(e) {
	if (e.log) {
		let t = [];
		for (let n = Math.floor(Math.log10(e.min)); n <= Math.ceil(Math.log10(e.max)); n++) for (let r of [
			1,
			2,
			5
		]) {
			let i = r * 10 ** n;
			i >= e.min * .999 && i <= e.max * 1.001 && t.push(i);
		}
		return t;
	}
	let t = e.max - e.min, n = t / 5, r = 10 ** Math.floor(Math.log10(n)), i = [
		1,
		2,
		2.5,
		5,
		10
	].map((e) => e * r).find((e) => t / e <= 6) ?? r * 10, a = [];
	for (let t = Math.ceil(e.min / i) * i; t <= e.max + i * 1e-6; t += i) a.push(Number(t.toPrecision(12)));
	return a;
}
var Ne = (e) => e < 0 ? 0 : e > 1 ? 1 : e, Pe = (e) => Math.abs(e) >= 1e3 ? `${Math.round(e / 100) / 10}k` : String(Number(e.toPrecision(3)));
// src/lib/components/layout.tsx
function Fe({ variant: e = "raised", textured: t = !1, className: n, ...r }) {
	return /* @__PURE__ */ d("section", {
		className: z("dl-card", `dl-card--${e}`, t && "dl-textured", n),
		...r
	});
}
function Ie({ className: e, ...t }) {
	return /* @__PURE__ */ d("div", {
		className: z("dl-card__body", e),
		...t
	});
}
function Le({ title: e, subtitle: t, action: n, className: r, children: i, ...a }) {
	return /* @__PURE__ */ f("header", {
		className: z("dl-card__header", r),
		...a,
		children: [/* @__PURE__ */ f("div", {
			className: "dl-card__heading",
			children: [
				e !== void 0 && /* @__PURE__ */ d("div", {
					className: "dl-card__title",
					children: e
				}),
				t !== void 0 && /* @__PURE__ */ d("div", {
					className: "dl-card__subtitle",
					children: t
				}),
				i
			]
		}), n !== void 0 && /* @__PURE__ */ d("div", {
			className: "dl-card__action",
			children: n
		})]
	});
}
function Re({ className: e, ...t }) {
	return /* @__PURE__ */ d("footer", {
		className: z("dl-card__footer", e),
		...t
	});
}
function ze({ className: e, inset: t = !1 }) {
	return /* @__PURE__ */ d("hr", { className: z("dl-divider", t && "dl-divider--inset", e) });
}
function Be({ direction: e = "column", gap: t = 12, align: n, justify: r, wrap: i, className: a, style: o, ...s }) {
	let c = r === "between" ? "space-between" : r === "start" ? "flex-start" : r === "end" ? "flex-end" : r, l = n === "start" ? "flex-start" : n === "end" ? "flex-end" : n;
	return /* @__PURE__ */ d("div", {
		className: z("dl-stack", a),
		style: {
			flexDirection: e,
			gap: t,
			alignItems: l,
			justifyContent: c,
			flexWrap: i ? "wrap" : void 0,
			...o
		},
		...s
	});
}
// src/lib/components/text.tsx
function Ve({ tone: e = "secondary", size: t, weight: n, mono: r, numeric: i, truncate: a, as: o, className: s, ...c }) {
	return /* @__PURE__ */ d(o ?? "span", {
		className: z("dl-text", `dl-text--${e}`, t && `dl-text--${t}`, n && `dl-text--${n}`, r && "dl-text--mono", i && "dl-text--numeric", a && "dl-text--truncate", s),
		...c
	});
}
function He({ value: e, label: t, size: n = "lg", className: r }) {
	return /* @__PURE__ */ f("p", {
		className: z("dl-stat", `dl-stat--${n}`, r),
		children: [/* @__PURE__ */ d("span", {
			className: "dl-stat__value",
			children: e
		}), t !== void 0 && /* @__PURE__ */ d("span", {
			className: "dl-stat__label",
			children: t
		})]
	});
}
function Ue({ icon: e, color: t, className: n, style: r, children: i, ...a }) {
	return /* @__PURE__ */ f("p", {
		className: z("dl-status", n),
		style: B(t, r),
		...a,
		children: [e !== void 0 && /* @__PURE__ */ d("span", {
			className: "dl-status__icon",
			children: e
		}), i]
	});
}
function We({ className: e, ...t }) {
	return /* @__PURE__ */ d("span", {
		className: z("dl-strong", e),
		...t
	});
}
function Ge({ className: e, ...t }) {
	return /* @__PURE__ */ d("span", {
		className: z("dl-muted", e),
		...t
	});
}
function Ke({ className: e, ...t }) {
	return /* @__PURE__ */ d("span", {
		className: z("dl-path", e),
		...t
	});
}
function qe({ className: e, ...t }) {
	return /* @__PURE__ */ d("kbd", {
		className: z("dl-kbd", e),
		...t
	});
}
// src/lib/components/controls.tsx
function Je({ variant: e = "soft", size: t = "md", color: n, loading: r = !1, icon: i, iconRight: a, disabled: o, className: s, style: c, children: l, type: u = "button", ...p }) {
	return /* @__PURE__ */ f("button", {
		type: u,
		className: z("dl-button", `dl-button--${e}`, `dl-button--${t}`, r && "is-loading", s),
		style: B(e === "glow" ? n ?? "blue" : n, c),
		disabled: o || r,
		"aria-busy": r || void 0,
		...p,
		children: [
			r ? /* @__PURE__ */ d(Ce, {
				size: t === "sm" ? 11 : 13,
				label: "Working"
			}) : i,
			l !== void 0 && /* @__PURE__ */ d("span", {
				className: "dl-button__label",
				children: l
			}),
			a
		]
	});
}
function Ye({ icon: e, className: t, variant: n = "ghost", ...r }) {
	return /* @__PURE__ */ d(Je, {
		variant: n,
		icon: e,
		className: z("dl-iconbutton", t),
		...r
	});
}
function Xe({ checked: e, onChange: t, label: n, description: r, color: i = "green", className: a, style: o, disabled: s, ...c }) {
	return /* @__PURE__ */ f("label", {
		className: z("dl-toggle", "dl-switch", s && "is-disabled", a),
		style: B(i, o),
		children: [
			/* @__PURE__ */ d("input", {
				type: "checkbox",
				role: "switch",
				className: "dl-toggle__input",
				checked: e,
				disabled: s,
				onChange: (e) => t(e.currentTarget.checked),
				...c
			}),
			/* @__PURE__ */ d("span", {
				className: "dl-switch__track",
				"aria-hidden": !0,
				children: /* @__PURE__ */ d("span", { className: "dl-switch__thumb" })
			}),
			(n !== void 0 || r !== void 0) && /* @__PURE__ */ f("span", {
				className: "dl-toggle__text",
				children: [n !== void 0 && /* @__PURE__ */ d("span", {
					className: "dl-toggle__label",
					children: n
				}), r !== void 0 && /* @__PURE__ */ d("span", {
					className: "dl-toggle__description",
					children: r
				})]
			})
		]
	});
}
function Ze({ checked: e, onChange: t, label: n, description: r, color: i = "blue", className: a, style: o, disabled: s, ...c }) {
	return /* @__PURE__ */ f("label", {
		className: z("dl-toggle", "dl-checkbox", s && "is-disabled", a),
		style: B(i, o),
		children: [
			/* @__PURE__ */ d("input", {
				type: "checkbox",
				className: "dl-toggle__input",
				checked: e,
				disabled: s,
				onChange: (e) => t(e.currentTarget.checked),
				...c
			}),
			/* @__PURE__ */ d("span", {
				className: "dl-checkbox__box",
				"aria-hidden": !0,
				children: /* @__PURE__ */ d("svg", {
					viewBox: "0 0 16 16",
					width: "12",
					height: "12",
					children: /* @__PURE__ */ d("path", {
						d: "M3 8.6 6.4 11.9 13 4.6",
						fill: "none",
						stroke: "currentColor",
						strokeWidth: "2.2",
						strokeLinecap: "round",
						strokeLinejoin: "round"
					})
				})
			}),
			(n !== void 0 || r !== void 0) && /* @__PURE__ */ f("span", {
				className: "dl-toggle__text",
				children: [n !== void 0 && /* @__PURE__ */ d("span", {
					className: "dl-toggle__label",
					children: n
				}), r !== void 0 && /* @__PURE__ */ d("span", {
					className: "dl-toggle__description",
					children: r
				})]
			})
		]
	});
}
function Qe({ options: e, value: t, onChange: n, size: r = "md", className: i, "aria-label": o }) {
	let l = s(null), [u, p] = c(null);
	return a(() => {
		let e = l.current?.querySelector("[aria-checked=\"true\"]");
		if (!e) return;
		let t = () => p({
			x: e.offsetLeft,
			w: e.offsetWidth
		});
		t();
		let n = new ResizeObserver(t);
		return n.observe(e), () => n.disconnect();
	}, [t, e]), /* @__PURE__ */ f("div", {
		ref: l,
		className: z("dl-segmented", `dl-segmented--${r}`, i),
		role: "radiogroup",
		"aria-label": o,
		onKeyDown: (r) => {
			let i = r.key === "ArrowRight" || r.key === "ArrowDown" ? 1 : r.key === "ArrowLeft" || r.key === "ArrowUp" ? -1 : 0;
			if (!i) return;
			r.preventDefault();
			let a = e[(e.findIndex((e) => e.value === t) + i + e.length) % e.length];
			a && (n(a.value), requestAnimationFrame(() => l.current?.querySelector("[aria-checked=\"true\"]")?.focus()));
		},
		children: [u && /* @__PURE__ */ d("span", {
			className: "dl-segmented__indicator",
			style: {
				transform: `translateX(${u.x}px)`,
				width: u.w
			},
			"aria-hidden": !0
		}), e.map((e) => {
			let r = e.value === t;
			return /* @__PURE__ */ f("button", {
				type: "button",
				role: "radio",
				"aria-checked": r,
				tabIndex: r ? 0 : -1,
				className: "dl-segmented__option",
				onClick: () => n(e.value),
				children: [e.icon, e.label]
			}, e.value);
		})]
	});
}
function $e({ label: e, hint: t, icon: n, trailing: r, mono: a, invalid: o, size: s = "md", className: c, id: l, ...u }) {
	let p = i(), m = l ?? p, h = t === void 0 ? void 0 : `${m}-hint`;
	return /* @__PURE__ */ f("div", {
		className: z("dl-field", `dl-field--${s}`, o && "is-invalid", c),
		children: [
			e !== void 0 && /* @__PURE__ */ d("label", {
				className: "dl-field__label",
				htmlFor: m,
				children: e
			}),
			/* @__PURE__ */ f("div", {
				className: "dl-field__control",
				children: [
					n !== void 0 && /* @__PURE__ */ d("span", {
						className: "dl-field__icon",
						children: n
					}),
					/* @__PURE__ */ d("input", {
						id: m,
						className: z("dl-field__input", a && "dl-text--mono"),
						"aria-invalid": o || void 0,
						"aria-describedby": h,
						...u
					}),
					r !== void 0 && /* @__PURE__ */ d("span", {
						className: "dl-field__trailing",
						children: r
					})
				]
			}),
			t !== void 0 && /* @__PURE__ */ d("p", {
				id: h,
				className: "dl-field__hint",
				children: t
			})
		]
	});
}
// src/lib/components/display.tsx
function et({ color: e = "slate", variant: t = "soft", dot: n = !1, pulse: r = !1, className: i, style: a, children: o, ...s }) {
	return /* @__PURE__ */ f("span", {
		className: z("dl-badge", `dl-badge--${t}`, i),
		style: B(e, a),
		...s,
		children: [n && /* @__PURE__ */ d("span", {
			className: z("dl-badge__dot", r && "is-pulsing"),
			"aria-hidden": !0
		}), o]
	});
}
function tt({ columns: e = 3, className: t, style: n, ...r }) {
	return /* @__PURE__ */ d("ul", {
		className: z("dl-legend", t),
		style: {
			"--dl-columns": e,
			...n
		},
		...r
	});
}
function nt({ id: e, icon: t, color: n, label: r, value: i, className: a }) {
	let { focused: o, dimmed: s, handlers: c } = y(e);
	return /* @__PURE__ */ f("li", {
		className: z("dl-legend__item", o && "is-focus", s && "is-dimmed", a),
		style: B(n),
		...c,
		children: [
			t === void 0 ? n !== void 0 && /* @__PURE__ */ d("span", {
				className: "dl-legend__swatch",
				"aria-hidden": !0
			}) : /* @__PURE__ */ d("span", {
				className: "dl-legend__icon",
				children: t
			}),
			/* @__PURE__ */ d("span", {
				className: "dl-legend__label",
				children: r
			}),
			i !== void 0 && /* @__PURE__ */ d("span", {
				className: "dl-legend__value",
				children: i
			})
		]
	});
}
function rt({ className: e, ...t }) {
	return /* @__PURE__ */ d("ul", {
		className: z("dl-list", e),
		...t
	});
}
function it({ id: e, icon: t, color: n, label: r, description: i, trailing: a, onClick: o, className: s }) {
	let { focused: c, dimmed: l, handlers: p } = y(e), m = /* @__PURE__ */ f(u, { children: [
		t !== void 0 && /* @__PURE__ */ d("span", {
			className: "dl-list__icon",
			children: t
		}),
		/* @__PURE__ */ f("span", {
			className: "dl-list__text",
			children: [/* @__PURE__ */ d("span", {
				className: "dl-list__label",
				children: r
			}), i !== void 0 && /* @__PURE__ */ d("span", {
				className: "dl-list__description",
				children: i
			})]
		}),
		a !== void 0 && /* @__PURE__ */ d("span", {
			className: "dl-list__trailing",
			children: a
		})
	] });
	return /* @__PURE__ */ d("li", {
		className: z("dl-list__item", c && "is-focus", l && "is-dimmed", s),
		style: B(n),
		...p,
		children: o ? /* @__PURE__ */ d("button", {
			type: "button",
			className: "dl-list__row",
			onClick: o,
			children: m
		}) : /* @__PURE__ */ d("div", {
			className: "dl-list__row",
			children: m
		})
	});
}
function at({ icon: e, color: t, action: n, children: r, messageKey: i, className: a }) {
	return /* @__PURE__ */ f("div", {
		className: z("dl-notice", a),
		style: B(t),
		children: [
			e !== void 0 && /* @__PURE__ */ d("span", {
				className: "dl-notice__icon",
				children: e
			}),
			/* @__PURE__ */ d("span", {
				className: "dl-notice__text",
				children: r
			}),
			n
		]
	}, i);
}
function ot({ content: t, side: n = "top", children: r, className: a, style: o }) {
	let s = i();
	return /* @__PURE__ */ f("span", {
		className: z("dl-tooltip", `dl-tooltip--${n}`, a),
		style: o,
		children: [e(r, { "aria-describedby": s }), /* @__PURE__ */ d("span", {
			role: "tooltip",
			id: s,
			className: "dl-tooltip__bubble",
			children: t
		})]
	});
}
// src/lib/components/meter.tsx
function st({ value: e, color: t = "blue", tick: n, width: r, className: i, style: a, "aria-label": o }) {
	let s = ct(e), c = n === void 0 ? void 0 : ct(n);
	return /* @__PURE__ */ f("span", {
		className: z("dl-meter", i),
		style: {
			width: r,
			flex: r === void 0 ? "1 1 auto" : "none",
			"--dl-meter-c": h(t),
			...a
		},
		role: "img",
		"aria-label": o ?? `${Math.round(s * 100)}%`,
		children: [/* @__PURE__ */ d("span", {
			className: "dl-meter__fill",
			style: { width: `${s * 100}%` }
		}), c !== void 0 && /* @__PURE__ */ d("span", {
			className: "dl-meter__tick",
			style: { left: `${c * 100}%` }
		})]
	});
}
var ct = (e) => Number.isFinite(e) ? Math.min(1, Math.max(0, e)) : 0, lt = Math.PI * 2, ut = /* @__PURE__ */ new Set(), dt = class {
	dots = new U();
	emphasisMap = /* @__PURE__ */ new Map();
	hitList = [];
	seen = /* @__PURE__ */ new Set();
	settling = !1;
	W = 0;
	H = 0;
	cols = 0;
	rows = 0;
	pitch = 4;
	x0 = 0;
	y0 = 0;
	dotSize = 2;
	time = 0;
	reveal = 1;
	hover = null;
	opts;
	hidden = ut;
	dt = 0;
	begin(e, t, n, r, i, a, o) {
		this.W = e, this.H = t, this.opts = r, this.hidden = r.hidden ?? ut, this.time = r.motion ? i : 0, this.reveal = a, this.hover = r.hover, this.dt = o;
		let s = oe(e, t, r.dot, r.dot + r.gap, 0, n);
		if (this.cols = s.cols, this.rows = s.rows, this.pitch = s.pitch, this.x0 = s.x0, this.y0 = s.y0, this.dotSize = s.dot, this.hitList = [], this.seen.clear(), this.settling = !1, this.dots.resize(e, t, n), this.dots.clear(), r.field > 0) {
			let e = new Set(r.gridX.map((e) => this.col(e))), t = new Set(r.gridY.map((e) => this.row(e)));
			for (let n = 0; n < this.cols; n++) {
				let i = e.has(n);
				for (let e = 0; e < this.rows; e++) this.raw(n, e, W, i || t.has(e) ? r.field * 2.4 : r.field, 0);
			}
		}
	}
	end(e) {
		for (let e of this.emphasisMap.keys()) this.seen.has(e) || this.emphasisMap.delete(e);
		return this.dots.flush(e), this.settling;
	}
	get hits() {
		return this.hitList;
	}
	isHidden(e) {
		return e !== void 0 && this.hidden.has(e);
	}
	col(e) {
		return Math.round(mt(e) * (this.cols - 1));
	}
	row(e) {
		return Math.round(mt(e) * (this.rows - 1));
	}
	px(e) {
		return e * this.W;
	}
	py(e) {
		return e * this.H;
	}
	cx(e) {
		return this.x0 + e * this.pitch + this.dotSize / 2;
	}
	cy(e) {
		return this.y0 + e * this.pitch + this.dotSize / 2;
	}
	emphasis(e) {
		if (e === void 0) return {
			dim: this.opts.focus === null ? 1 : .6,
			boost: 0
		};
		let t = this.emphasisMap.get(e);
		if (!this.seen.has(e)) {
			this.seen.add(e);
			let n = this.opts.focus === null ? 1 : this.opts.focus === e ? 1.3 : .25, r = t ?? 1;
			t = r + (n - r) * (1 - Math.exp(-this.dt * 12)), Math.abs(n - t) < .003 ? t = n : this.settling = !0, this.emphasisMap.set(e, t);
		}
		let n = t ?? 1;
		return {
			dim: Math.min(1, n),
			boost: Math.max(0, (n - 1) / .3)
		};
	}
	front(e, t) {
		let n = this.reveal;
		if (n >= 1) return 0;
		switch (this.opts.sweep) {
			case "x": {
				let t = n * (this.cols + 10);
				return e > t ? -1 : Math.exp(-(t - e) / 3);
			}
			case "y": {
				let e = n * (this.rows + 10), r = this.rows - 1 - t;
				return r > e ? -1 : Math.exp(-(e - r) / 3);
			}
			case "radial": {
				let r = ht(this.cx(e) - this.W / 2, this.cy(t) - this.H / 2) / lt;
				return r > n ? -1 : Math.exp(-(n - r) * 40);
			}
			default: return 0;
		}
	}
	raw(e, t, n, r, i) {
		e < 0 || t < 0 || e >= this.cols || t >= this.rows || this.dots.dot(this.x0 + e * this.pitch, this.y0 + t * this.pitch, this.dotSize, n, r, i);
	}
	cell(e, t, n, r = .9, i = 0, a) {
		if (e < 0 || t < 0 || e >= this.cols || t >= this.rows || this.isHidden(a)) return;
		let o = this.front(e, t);
		if (o < 0) return;
		let { dim: s, boost: c } = this.emphasis(a), l = typeof n == "string" ? G(n) : n;
		this.raw(e, t, l, Math.min(1, r * s + .15 * c), Math.min(1, i * Math.max(s, .4) + o * .7));
	}
	living(e, t, n, r) {
		return ue(e, t, n, this.time, r);
	}
	dot(e, t, n, r = {}) {
		let i = this.isHover(r.id, e, t), a = this.col(e), o = this.row(t);
		if (r.px !== void 0 && r.px > 0) {
			let s = r.px, c = e * this.W, l = t * this.H, u = r.alpha ?? 1, d = i ? .75 : r.white ?? .12, f = (s + this.pitch) / this.pitch;
			for (let e = -Math.ceil(f); e <= Math.ceil(f); e++) for (let t = -Math.ceil(f); t <= Math.ceil(f); t++) {
				let i = e === 0 && t === 0;
				!i && Math.hypot(this.cx(a + e) - c, this.cy(o + t) - l) > s || this.cell(a + e, o + t, n, u * (i ? 1 : .88), d, r.id);
			}
			r.ring && this.ring(a, o, s + 1.5, r.ring);
			return;
		}
		let s = Math.max(1, Math.round(r.size ?? 3)), c = -Math.floor((s - 1) / 2);
		for (let e = c; e < c + s; e++) for (let t = c; t < c + s; t++) {
			let c = e === 0 && t === 0;
			this.cell(a + e, o + t, n, (r.alpha ?? 1) * (c ? 1 : .85), i ? .75 : c && s > 1 ? .5 : r.white ?? .1, r.id);
		}
		if (r.ring) {
			let e = Math.ceil(s / 2) + 1;
			for (let t = -e; t <= e; t++) this.cell(a + t, o - e, r.ring, .95), this.cell(a + t, o + e, r.ring, .95), this.cell(a - e, o + t, r.ring, .95), this.cell(a + e, o + t, r.ring, .95);
		}
	}
	ring(e, t, n, r) {
		let i = e * this.pitch + this.dotSize / 2, a = t * this.pitch + this.dotSize / 2, o = (n + this.pitch) / this.pitch;
		for (let s = -Math.ceil(o); s <= Math.ceil(o); s++) for (let c = -Math.ceil(o); c <= Math.ceil(o); c++) {
			let o = Math.hypot((e + s) * this.pitch + this.dotSize / 2 - i, (t + c) * this.pitch + this.dotSize / 2 - a);
			o < n - this.pitch / 2 || o > n + this.pitch / 2 || this.cell(e + s, t + c, r, .95);
		}
	}
	line(e, t, n, r, i, a = {}) {
		let o = [this.col(e), this.row(t)], s = [this.col(n), this.row(r)], c = Math.max(Math.abs(s[0] - o[0]), Math.abs(s[1] - o[1]), 1), l = K(a.id ?? i);
		for (let e = 0; e <= c; e++) {
			if (a.dash && e % a.dash !== 0) continue;
			let t = Math.round(o[0] + (s[0] - o[0]) * e / c), n = Math.round(o[1] + (s[1] - o[1]) * e / c), r = this.living(l, t, n, .85);
			this.cell(t, n, i, (a.alpha ?? .85) * (.6 + .4 * r.lit * r.twinkle), (a.white ?? 0) + r.sparkle * .5, a.id);
		}
	}
	polyline(e, t, n = {}) {
		for (let r = 1; r < e.length; r++) {
			let [i, a] = e[r - 1], [o, s] = e[r];
			n.step ? (this.line(i, a, o, a, t, n), this.line(o, a, o, s, t, n)) : this.line(i, a, o, s, t, n);
		}
	}
	rect(e, t, n, r, i, a = {}) {
		let o = this.col(Math.min(e, n)), s = this.col(Math.max(e, n)), c = this.row(Math.min(t, r)), l = this.row(Math.max(t, r));
		this.fillCells(i, a, (e) => {
			for (let t = o; t <= s; t++) for (let n = c; n <= l; n++) e(t, n, t === o || t === s || n === c || n === l);
		});
	}
	area(e, t, n, r = {}) {
		if (e.length < 2) return;
		let i = (e) => typeof t == "number" ? t : vt(t, e), a = this.col(e[0][0]), o = this.col(e[e.length - 1][0]);
		this.fillCells(n, r, (t) => {
			for (let n = a; n <= o; n++) {
				let r = this.cols > 1 ? n / (this.cols - 1) : 0, a = this.row(vt(e, r)), o = this.row(i(r)), s = Math.min(a, o), c = Math.max(a, o);
				for (let e = s; e <= c; e++) t(n, e, e === a);
			}
		});
	}
	polygon(e, t, n = {}) {
		if (e.length < 3) return;
		let r = e.map((e) => e[0]), i = e.map((e) => e[1]), a = this.col(Math.min(...r)), o = this.col(Math.max(...r)), s = this.row(Math.min(...i)), c = this.row(Math.max(...i)), l = (e) => this.cols > 1 ? e / (this.cols - 1) : 0, u = (e) => this.rows > 1 ? e / (this.rows - 1) : 0, d = (t, n) => yt(l(t), u(n), e);
		this.fillCells(t, n, (e) => {
			for (let t = a; t <= o; t++) for (let n = s; n <= c; n++) {
				if (!d(t, n)) continue;
				let r = !d(t - 1, n) || !d(t + 1, n) || !d(t, n - 1) || !d(t, n + 1);
				e(t, n, r);
			}
		});
	}
	arc(e, t, n, r, i, a, o, s = {}) {
		let c = e * this.W, l = t * this.H, u = this.pitch, d = Math.max(0, Math.floor((c - r - u - this.x0) / this.pitch)), f = Math.min(this.cols - 1, Math.ceil((c + r + u - this.x0) / this.pitch)), p = Math.max(0, Math.floor((l - r - u - this.y0) / this.pitch)), m = Math.min(this.rows - 1, Math.ceil((l + r + u - this.y0) / this.pitch)), h = a - i >= lt - 1e-6, g = (e, t) => {
			let o = this.cx(e) - c, s = this.cy(t) - l, u = Math.hypot(o, s);
			return u < n || u > r ? !1 : h ? !0 : gt(ht(o, s), i, a);
		};
		this.fillCells(o, s, (e) => {
			for (let t = d; t <= f; t++) for (let n = p; n <= m; n++) {
				if (!g(t, n)) continue;
				let r = !g(t - 1, n) || !g(t + 1, n) || !g(t, n - 1) || !g(t, n + 1);
				e(t, n, r);
			}
		});
	}
	circle(e, t, n, r, i = {}) {
		this.arc(e, t, 0, n, 0, lt, r, i);
	}
	fillCells(e, t, n) {
		let r = t.mode ?? "solid", i = K(t.id ?? e), a = t.alpha ?? (r === "texture" ? .85 : .75), o = t.density ?? .4;
		n((n, s, c) => {
			if (r === "outline") {
				c && (!t.dash || (n + s) % t.dash === 0) && this.cell(n, s, e, a, t.white ?? 0, t.id);
				return;
			}
			let l = this.living(i, n, s, r === "texture" ? o : .6);
			if (r === "texture") {
				let r = c ? a * .75 : .12 + a * .75 * l.lit * l.twinkle;
				this.cell(n, s, e, r, (t.white ?? 0) + l.sparkle * .6, t.id);
			} else this.cell(n, s, e, a * (.62 + .38 * l.lit * l.twinkle), (t.white ?? 0) + l.sparkle * .5, t.id);
		});
	}
	hit(e, t, n, r) {
		if (this.isHidden(e)) return;
		let i = r ?? (n.kind === "point" ? {
			x: n.x,
			y: n.y
		} : n.kind === "rect" ? {
			x: (n.x0 + n.x1) / 2,
			y: Math.min(n.y0, n.y1)
		} : n.kind === "column" ? {
			x: (n.x0 + n.x1) / 2,
			y: 0
		} : _t(n.cx, n.cy, (n.r0 + n.r1) / 2, (n.a0 + n.a1) / 2));
		this.hitList.push({
			id: e,
			datum: t,
			shape: n,
			anchor: i
		});
	}
	hitPoint(e, t, n, r, i = 12) {
		this.hit(e, t, {
			kind: "point",
			x: n * this.W,
			y: r * this.H,
			r: i
		});
	}
	hitRect(e, t, n, r, i, a) {
		this.hit(e, t, {
			kind: "rect",
			x0: Math.min(n, i) * this.W,
			y0: Math.min(r, a) * this.H,
			x1: Math.max(n, i) * this.W,
			y1: Math.max(r, a) * this.H
		});
	}
	hitArc(e, t, n, r, i, a, o, s) {
		this.hit(e, t, {
			kind: "arc",
			cx: n * this.W,
			cy: r * this.H,
			r0: i,
			r1: a,
			a0: o,
			a1: s
		});
	}
	isHover(e, t, n) {
		let r = this.hover;
		return !r || e === void 0 || r.id !== e || r.shape.kind !== "point" ? !1 : Math.abs(r.shape.x - t * this.W) < 1 && Math.abs(r.shape.y - n * this.H) < 1;
	}
};
function ft(e, t, n) {
	let r = null, i = Infinity;
	for (let a = e.length - 1; a >= 0; a--) {
		let o = e[a], s = o.shape;
		if (s.kind === "point") {
			let e = Math.hypot(s.x - t, s.y - n);
			e <= s.r && e < i && (r = o, i = e);
		} else if (r === null || i === Infinity) {
			if (s.kind === "rect" && t >= s.x0 && t <= s.x1 && n >= s.y0 && n <= s.y1 || s.kind === "column" && t >= s.x0 && t < s.x1) return o;
			if (s.kind === "arc") {
				let e = Math.hypot(t - s.cx, n - s.cy);
				if (e >= s.r0 && e <= s.r1 && (s.a1 - s.a0 >= lt - 1e-6 || gt(ht(t - s.cx, n - s.cy), s.a0, s.a1))) return o;
			}
		}
	}
	return r;
}
var pt = class {
	painter = new dt();
	born = -1;
	frame(e, t, n, r, i, a, o = 1) {
		let s = e.begin();
		if (e.width <= 0 || e.height <= 0) return e.end(), !1;
		this.born < 0 && (this.born = r);
		let c = n.motion && n.sweep !== "none" ? Math.min(1, (r - this.born) / .9) : 1, l = 1 - (1 - c) ** 2, u = this.painter;
		u.begin(e.width, e.height, e.dpr, n, r, c >= 1 ? 1 : l, i), t(u);
		let d = u.end(s);
		return e.end(o), a || c < 1 || d;
	}
	restart() {
		this.born = -1;
	}
}, mt = (e) => e < 0 ? 0 : e > 1 ? 1 : e;
function ht(e, t) {
	let n = Math.atan2(e, -t);
	return n < 0 ? n + lt : n;
}
function gt(e, t, n) {
	let r = n - t, i = (e - t) % lt;
	return i < 0 && (i += lt), i <= r;
}
function _t(e, t, n, r) {
	return {
		x: e + n * Math.sin(r),
		y: t - n * Math.cos(r)
	};
}
function vt(e, t) {
	if (t <= e[0][0]) return e[0][1];
	for (let n = 1; n < e.length; n++) {
		let [r, i] = e[n];
		if (t <= r) {
			let [a, o] = e[n - 1];
			return r === a ? i : o + (i - o) * (t - a) / (r - a);
		}
	}
	return e[e.length - 1][1];
}
function yt(e, t, n) {
	let r = !1;
	for (let i = 0, a = n.length - 1; i < n.length; a = i++) {
		let [o, s] = n[i], [c, l] = n[a];
		s > t != l > t && e < (c - o) * (t - s) / (l - s) + o && (r = !r);
	}
	return r;
}
// src/lib/charts/scales.ts
function bt(e, t = !1) {
	let n = (e) => t ? 1 - e : e;
	if (e.type === "band") {
		let r = Math.max(1, e.domain.length), i = e.padding ?? .25, a = new Map(e.domain.map((e, t) => [e, t])), o = 1 / r, s = ((e) => n(((a.get(String(e)) ?? 0) + .5) * o));
		return s.bandwidth = o * (1 - i), s.start = (e) => {
			let r = ((a.get(e) ?? 0) + .5) * o;
			return n(t ? r + s.bandwidth / 2 : r - s.bandwidth / 2);
		}, s.ticks = e.domain, s.label = (t) => e.format ? e.format(String(t)) : String(t), s.isBand = !0, s;
	}
	let r = e.type === "log", i = r ? Math.log10(Math.max(1e-12, e.min)) : e.min, a = (r ? Math.log10(Math.max(e.min * 1.0001, e.max)) : e.max) - i || 1, o = ((e) => {
		let t = Number(e), o = ((r ? Math.log10(Math.max(1e-12, t)) : t) - i) / a;
		return n(o < 0 ? 0 : o > 1 ? 1 : o);
	});
	return o.bandwidth = 0, o.start = () => 0, o.ticks = e.ticks ?? xt(e.min, e.max, r), o.label = (t) => e.format ? e.format(Number(t)) : q(Number(t)), o.isBand = !1, o;
}
function xt(e, t, n = !1) {
	if (n) {
		let n = [];
		for (let r = Math.floor(Math.log10(e)); r <= Math.ceil(Math.log10(t)); r++) for (let i of [
			1,
			2,
			5
		]) {
			let a = i * 10 ** r;
			a >= e * .999 && a <= t * 1.001 && n.push(a);
		}
		return n;
	}
	let r = t - e;
	if (!(r > 0)) return [e];
	let i = r / 5, a = 10 ** Math.floor(Math.log10(i)), o = [
		1,
		2,
		2.5,
		5,
		10
	].map((e) => e * a).find((e) => r / e <= 6) ?? a * 10, s = [];
	for (let n = Math.ceil(e / o) * o; n <= t + o * 1e-6; n += o) s.push(Number(n.toPrecision(12)));
	return s;
}
function q(e) {
	let t = Math.abs(e);
	return t >= 1e6 ? `${Number((e / 1e6).toPrecision(3))}M` : t >= 1e3 ? `${Number((e / 1e3).toPrecision(3))}k` : String(Number(e.toPrecision(3)));
}
function J(e, t = 0) {
	let n = Infinity, r = -Infinity;
	for (let t of e) t < n && (n = t), t > r && (r = t);
	if (!Number.isFinite(n)) return [0, 1];
	let i = (r - n || Math.abs(r) || 1) * t;
	return [n - i, r + i];
}
// src/lib/charts/DotFrame.tsx
var St = {
	min: 0,
	max: 1,
	hideTicks: !0
};
function Y(e) {
	return e.legend ? /* @__PURE__ */ d(_, { children: /* @__PURE__ */ d(Ct, { ...e }) }) : /* @__PURE__ */ d(Ct, { ...e });
}
function Ct({ height: e = 280, x: t, y: n, draw: i, tooltip: a, renderTip: l, onMarkClick: u, hidden: p, legend: m, focus: h, onFocusChange: g, sweep: _ = "x", field: y = .04, grid: x = !0, live: S = !1, margin: C, overlay: w, dot: T = 2.5, gap: E = 1.75, glow: D = 1, className: O, style: k, "aria-label": A }) {
	let j = M(), N = v(), P = s(null);
	P.current ??= new pt();
	let [F, I] = c(null), L = o(() => bt(t ?? St), [t]), B = o(() => bt(n ?? St, !(n && n.type === "band")), [n]), V = !!t && !t.hideTicks, H = !!n && !n.hideTicks, ee = n?.type === "band", te = H ? Math.max(0, ...B.ticks.map((e) => B.label(e).length)) : 0, ne = C?.top ?? (n?.label ? 24 : H ? 10 : 4), U = C?.left ?? (H ? Math.round(Math.min(ee ? 170 : 120, Math.max(30, te * (ee ? 7.2 : 6.7) + 16))) : 4), W = C?.bottom ?? (V ? 26 : 4) + (t?.label ? 16 : 0), re = C?.right ?? (V ? 16 : 4), G = Math.max(1, e - ne - W), ie = o(() => x && t && !L.isBand ? L.ticks.map((e) => L(e)) : [], [
		x,
		t,
		L
	]), ae = o(() => x && n && !B.isBand ? B.ticks.map((e) => B(e)) : [], [
		x,
		n,
		B
	]), oe = h === void 0 ? N?.focus ?? F?.id ?? null : h, { boxRef: se, canvasRef: ce, canvasStyle: K } = R((e, t, n) => P.current.frame(e, (e) => i(e, L, B), {
		motion: !j,
		dot: T,
		gap: E,
		sweep: _,
		field: y,
		gridX: ie,
		gridY: ae,
		focus: oe,
		hover: F,
		hidden: p
	}, t, n, S && !j, D), b(14)), le = (e) => {
		let t = e.currentTarget.getBoundingClientRect(), n = ft(P.current.painter.hits, e.clientX - t.left, e.clientY - t.top);
		(n?.id !== F?.id || n?.datum !== F?.datum) && (I(n), (n?.id ?? null) !== (F?.id ?? null) && g?.(n?.id ?? null));
	}, ue = (e) => {
		if (!u) return;
		let t = e.currentTarget.getBoundingClientRect(), n = ft(P.current.painter.hits, e.clientX - t.left, e.clientY - t.top);
		n && u(n);
	}, de = s({
		renderTip: l,
		tooltip: a,
		hidden: p
	});
	de.current = {
		renderTip: l,
		tooltip: a,
		hidden: p
	};
	let fe = s({
		x: 0,
		y: 0
	});
	r(() => {
		let { renderTip: e, tooltip: t, hidden: n } = de.current;
		if (!e) return;
		if (!F || !t || n?.has(F.id)) {
			e(null, fe.current);
			return;
		}
		let r = se.current?.getBoundingClientRect(), i = r ? {
			x: r.left + F.anchor.x,
			y: r.top + F.anchor.y
		} : fe.current;
		fe.current = i, e(t(F), i);
	}, [F, se]), r(() => () => de.current.renderTip?.(null, fe.current), []), r(() => {
		F && p?.has(F.id) && I(null);
	}, [p, F]);
	let pe = (e) => `calc(${U}px + (100% - ${U + re}px) * ${e})`;
	return /* @__PURE__ */ f("div", {
		className: z("dl-frame", O),
		style: k,
		role: "img",
		"aria-label": A,
		children: [/* @__PURE__ */ f("div", {
			className: "dl-frame__chart",
			style: { height: e },
			children: [
				n?.label && /* @__PURE__ */ d("span", {
					className: "dl-frame__ytitle",
					children: n.label
				}),
				H && B.ticks.map((e) => /* @__PURE__ */ d("span", {
					className: ee ? "dl-frame__ytick is-band" : "dl-frame__ytick",
					style: {
						top: ne + B(e) * G,
						width: U - 10
					},
					title: ee ? B.label(e) : void 0,
					children: B.label(e)
				}, `y${e}`)),
				V && L.ticks.map((e) => /* @__PURE__ */ d("span", {
					className: "dl-frame__xtick",
					style: {
						left: pe(L(e)),
						top: ne + G + 8
					},
					children: L.label(e)
				}, `x${e}`)),
				t?.label && /* @__PURE__ */ d("span", {
					className: "dl-frame__xtitle",
					style: {
						left: U,
						right: re,
						top: ne + G + 24
					},
					children: t.label
				}),
				/* @__PURE__ */ f("div", {
					ref: se,
					className: "dl-frame__area",
					style: {
						left: U,
						right: re,
						top: ne,
						height: G
					},
					onPointerMove: le,
					onClick: ue,
					onPointerLeave: () => {
						I(null), F && g?.(null);
					},
					children: [
						/* @__PURE__ */ d("canvas", {
							ref: ce,
							style: K
						}),
						w !== void 0 && /* @__PURE__ */ d("div", {
							className: "dl-frame__overlay",
							children: w
						}),
						a && F && !l && /* @__PURE__ */ d("div", {
							className: "dl-dotchart__tip dl-frame__tip",
							style: {
								left: F.anchor.x,
								top: F.anchor.y
							},
							children: a(F)
						})
					]
				})
			]
		}), m && /* @__PURE__ */ d(tt, {
			columns: m.length <= 4 ? Math.min(2, m.length) : 3,
			className: "dl-frame__legend",
			children: m.map((e) => /* @__PURE__ */ d(nt, {
				id: e.id,
				color: e.color,
				label: e.label
			}, e.id))
		})]
	});
}
// src/lib/charts/bars.tsx
function wt({ data: e, orientation: t = "vertical", color: n = "blue", max: r, height: i = 260, format: a = q, fill: o = "solid", tooltip: s, "aria-label": c }) {
	let l = r ?? Math.max(1e-9, ...e.map((e) => e.value)), p = e.map((e) => e.label), m = t === "vertical", g = {
		min: 0,
		max: l,
		format: a
	};
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: m ? {
			type: "band",
			domain: p
		} : g,
		y: m ? g : {
			type: "band",
			domain: p,
			padding: .35
		},
		sweep: m ? "y" : "x",
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			a(e.datum.value)
		] }),
		draw: (t, r, i) => {
			for (let a of e) {
				let e = h(a.color ?? n), s = a.label;
				if (m) {
					let n = r.start(a.label), c = n + r.bandwidth, l = i(a.value);
					t.rect(n, l, c, 1, e, {
						id: s,
						mode: o
					}), t.line(n, l, c, l, e, {
						id: s,
						white: .55,
						alpha: 1
					}), t.hitRect(s, a, n, l, c, 1);
				} else {
					let n = i.start(a.label), c = n + i.bandwidth, l = r(a.value);
					t.rect(0, n, l, c, e, {
						id: s,
						mode: o
					}), t.line(l, n, l, c, e, {
						id: s,
						white: .55,
						alpha: 1
					}), t.hitRect(s, a, 0, n, l, c);
				}
			}
		}
	});
}
function Tt({ categories: e, series: t, height: n = 260, max: r, format: i = q, fill: a = "solid", tooltip: s, "aria-label": c }) {
	let l = r ?? Math.max(1e-9, ...t.flatMap((e) => e.values)), p = o(() => e.map((e, n) => t.map((t) => {
		let r = t.values[n] ?? 0;
		return {
			value: r,
			datum: {
				category: e,
				seriesId: t.id,
				series: t.label,
				value: r
			},
			series: t
		};
	})), [e, t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			type: "band",
			domain: e,
			padding: .3
		},
		y: {
			min: 0,
			max: l,
			format: i
		},
		sweep: "y",
		legend: t.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})),
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.category,
			" · ",
			e.datum.series,
			" — ",
			i(e.datum.value)
		] }),
		draw: (n, r, i) => {
			let o = Math.max(1, t.length);
			p.forEach((t, s) => {
				let c = r.start(e[s]), l = r.bandwidth / o, u = l * .84;
				t.forEach((e, t) => {
					if (!(e.value > 0)) return;
					let r = c + t * l + (l - u) / 2, o = r + u, s = i(e.value), d = h(e.series.color);
					n.rect(r, s, o, 1, d, {
						id: e.series.id,
						mode: a
					}), n.line(r, s, o, s, d, {
						id: e.series.id,
						white: .55,
						alpha: 1
					}), n.hitRect(e.series.id, e.datum, r, s, o, 1);
				});
			});
		}
	});
}
function Et({ data: e, orientation: t = "vertical", color: n = "teal", max: r, height: i = 260, format: a = q, tooltip: o, "aria-label": s }) {
	let c = r ?? Math.max(1e-9, ...e.map((e) => e.value)), l = t === "vertical", p = e.map((e) => e.label), m = {
		min: 0,
		max: c,
		format: a
	};
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: l ? {
			type: "band",
			domain: p
		} : m,
		y: l ? m : {
			type: "band",
			domain: p,
			padding: .35
		},
		sweep: l ? "y" : "x",
		"aria-label": s,
		tooltip: (e) => o ? o(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			a(e.datum.value)
		] }),
		draw: (t, r, i) => {
			for (let a of e) {
				let e = h(a.color ?? n);
				if (l) {
					let n = r(a.label), o = i(a.value), s = r.bandwidth / 2;
					t.line(n, 1, n, o, e, {
						id: a.label,
						alpha: .55
					}), t.dot(n, o, e, {
						id: a.label,
						size: 3,
						white: .2
					}), t.hit(a.label, a, {
						kind: "rect",
						x0: t.px(n - s),
						y0: t.py(o),
						x1: t.px(n + s),
						y1: t.py(1)
					}, {
						x: t.px(n),
						y: t.py(o)
					});
				} else {
					let n = i(a.label), o = r(a.value), s = i.bandwidth / 2;
					t.line(0, n, o, n, e, {
						id: a.label,
						alpha: .55
					}), t.dot(o, n, e, {
						id: a.label,
						size: 3,
						white: .2
					}), t.hit(a.label, a, {
						kind: "rect",
						x0: t.px(0),
						y0: t.py(n - s),
						x1: t.px(o),
						y1: t.py(n + s)
					}, {
						x: t.px(o),
						y: t.py(n)
					});
				}
			}
		}
	});
}
function Dt({ data: e, fromLabel: t = "Before", toLabel: n = "After", fromColor: r = "slate", toColor: i = "green", min: a, max: o, height: s = 260, format: c = q, legend: l = !0, tooltip: p, "aria-label": m }) {
	let [g, _] = J(e.flatMap((e) => [e.from, e.to]), .06);
	return /* @__PURE__ */ d(Y, {
		height: s,
		x: {
			min: a ?? g,
			max: o ?? _,
			format: c
		},
		y: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .3
		},
		sweep: "x",
		legend: l ? [{
			id: "from",
			label: t,
			color: r
		}, {
			id: "to",
			label: n,
			color: i
		}] : void 0,
		"aria-label": m,
		tooltip: (e) => p ? p(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			c(e.datum.from),
			" → ",
			c(e.datum.to),
			" (",
			kt(e.datum.to - e.datum.from, c),
			")"
		] }),
		draw: (t, n, a) => {
			for (let o of e) {
				let e = a(o.label), s = n(o.from), c = n(o.to);
				t.line(s, e, c, e, h("slate"), { alpha: .5 }), t.dot(s, e, h(r), {
					id: "from",
					size: 3
				}), t.dot(c, e, h(i), {
					id: "to",
					size: 3,
					white: .25
				}), t.hitPoint("from", o, s, e, 13), t.hitPoint("to", o, c, e, 13);
			}
		}
	});
}
function Ot({ data: e, height: t = 260, format: n = q, upColor: r = "green", downColor: i = "red", totalColor: a = "blue", tooltip: s, "aria-label": c }) {
	let l = o(() => {
		let t = 0;
		return e.map((e) => {
			let n = e.type === "total", r = n ? 0 : t, i = n ? e.value : t + e.value;
			return t = i, {
				label: e.label,
				value: e.value,
				from: r,
				to: i,
				total: n,
				color: e.color
			};
		});
	}, [e]), p = Math.min(0, ...l.map((e) => Math.min(e.from, e.to))), m = Math.max(0, ...l.map((e) => Math.max(e.from, e.to)));
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			type: "band",
			domain: l.map((e) => e.label),
			padding: .3
		},
		y: {
			min: p,
			max: m,
			format: n
		},
		sweep: "y",
		"aria-label": c,
		tooltip: (e) => {
			let t = e.datum;
			return s ? s(t) : /* @__PURE__ */ f(u, { children: [
				t.label,
				" · ",
				t.total ? n(t.value) : kt(t.value, n),
				" — running ",
				n(t.to)
			] });
		},
		draw: (e, t, n) => {
			l.forEach((o, s) => {
				let c = t.start(o.label), u = c + t.bandwidth, d = h(o.color ?? (o.total ? a : o.value >= 0 ? r : i)), f = n(Math.max(o.from, o.to)), p = n(Math.min(o.from, o.to));
				if (e.rect(c, f, u, p, d, {
					id: o.label,
					mode: "solid"
				}), e.line(c, f, u, f, d, {
					id: o.label,
					white: .5,
					alpha: 1
				}), e.hitRect(o.label, o, c, f, u, p), s > 0 && !o.total) {
					let r = l[s - 1], i = n(r.to);
					e.line(t.start(r.label) + t.bandwidth, i, c, i, h("slate"), {
						alpha: .45,
						dash: 2
					});
				}
			});
		}
	});
}
function kt(e, t) {
	return `${e >= 0 ? "+" : ""}${t(e)}`;
}
// src/lib/charts/polar.tsx
var X = Math.PI * 2, At = Math.PI / 180;
function jt({ data: e, donut: t = 0, gapAngle: n = 2, height: r = 260, size: i, centre: a, legend: o = !0, format: s = q, tooltip: c, "aria-label": l }) {
	let p = e.reduce((e, t) => e + Math.max(0, t.value), 0) || 1, m = e.length > 1 ? n * Math.PI / 180 : 0, g = /* @__PURE__ */ d(Y, {
		height: i ?? r,
		sweep: "radial",
		field: 0,
		"aria-label": l,
		legend: o ? e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})) : void 0,
		overlay: a,
		tooltip: (e) => c ? c(e.datum, e.datum.value / p) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			s(e.datum.value),
			" · ",
			Math.round(e.datum.value / p * 100),
			"%"
		] }),
		draw: (n) => {
			let r = Math.min(n.W, n.H) / 2 - 4, i = r * Math.min(.9, Math.max(0, t)), a = 0;
			for (let t of e) {
				let e = Math.max(0, t.value) / p * X, o = a + m / 2, s = a + e - m / 2;
				if (a += e, s <= o) continue;
				let c = h(t.color);
				n.arc(.5, .5, i, r, o, s, c, {
					id: t.id,
					mode: "solid"
				}), n.arc(.5, .5, r - n.pitch, r, o, s, c, {
					id: t.id,
					mode: "solid",
					alpha: 1,
					white: .25
				}), n.hitArc(t.id, t, .5, .5, i, r, o, s);
			}
		}
	});
	return i === void 0 ? g : /* @__PURE__ */ d("div", {
		style: {
			width: i,
			marginInline: "auto"
		},
		children: g
	});
}
function Mt({ value: e, min: t = 0, max: n = 100, label: r, color: i = "teal", track: a = "slate", height: o = 240, format: s = q, tooltip: c, "aria-label": l }) {
	let p = n - t, m = p > 0 ? zt((e - t) / p) : 0, g = {
		label: r,
		value: e
	}, _ = -Math.PI * .75, v = Math.PI * 1.5;
	return /* @__PURE__ */ d(Y, {
		height: o,
		sweep: "radial",
		field: 0,
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label ? `${e.datum.label} · ` : "",
			s(e.datum.value),
			" · ",
			Math.round(m * 100),
			"% of scale"
		] }),
		overlay: /* @__PURE__ */ f(u, { children: [/* @__PURE__ */ d(Ve, {
			tone: "primary",
			weight: "semibold",
			style: {
				fontSize: 30,
				lineHeight: 1.05
			},
			children: s(e)
		}), r !== void 0 && /* @__PURE__ */ d(Ve, {
			tone: "muted",
			size: "xs",
			children: r
		})] }),
		draw: (e) => {
			let t = Math.min(e.W, e.H) / 2 - 10, n = t * .66, r = h(a);
			e.arc(.5, .5, n, t, _, _ + v, r, {
				mode: "solid",
				alpha: .1,
				id: "track"
			}), e.arc(.5, .5, n, t, _, _ + v, r, {
				mode: "outline",
				alpha: .45,
				dash: 2,
				id: "track"
			});
			let o = h(i), s = _ + v * m;
			m > 0 && (e.arc(.5, .5, n, t, _, s, o, {
				mode: "solid",
				id: "value"
			}), e.arc(.5, .5, t - e.pitch, t, _, s, o, {
				mode: "solid",
				id: "value",
				alpha: 1,
				white: .25
			}));
			for (let t = 0; t <= 4; t++) {
				let i = _ + t / 4 * v, [a, o] = Bt(e, n - 7, i), [s, c] = Bt(e, n - 1, i);
				e.line(a, o, s, c, r, { alpha: .7 });
			}
			let c = _ + v * m, [l, u] = Bt(e, n * .86, c), [d, f] = Bt(e, t - 1, c);
			e.line(l, u, d, f, o, {
				alpha: 1,
				white: .65,
				id: "value"
			}), e.dot(d, f, o, {
				size: 1,
				alpha: 1,
				white: .8,
				id: "value"
			}), e.hitArc("value", g, .5, .5, n, t, _, _ + v);
		}
	});
}
function Nt({ axes: e, series: t, max: n, height: r = 320, legend: i = !0, format: a = q, tooltip: s, "aria-label": c }) {
	let l = Math.max(1e-9, n ?? Math.max(0, ...t.flatMap((e) => e.values))), p = o(() => e.map((t, n) => n / Math.max(1, e.length) * X), [e]), m = (r - 8) / 2 - 14;
	return /* @__PURE__ */ d(Y, {
		height: r,
		sweep: "radial",
		field: 0,
		"aria-label": c,
		legend: i ? t.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})) : void 0,
		overlay: /* @__PURE__ */ d("div", {
			style: {
				position: "relative",
				width: "100%",
				height: "100%"
			},
			children: e.map((e, t) => {
				let n = p[t];
				return /* @__PURE__ */ d("span", {
					style: {
						position: "absolute",
						left: `calc(50% + ${Math.sin(n) * m}px)`,
						top: `calc(50% - ${Math.cos(n) * m}px)`,
						transform: "translate(-50%, -50%)",
						maxWidth: 92,
						color: "var(--dl-text-3)",
						fontSize: 11.5,
						lineHeight: 1.15,
						textAlign: "center"
					},
					children: e
				}, `${e}-${t}`);
			})
		}),
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.series.label,
			" · ",
			e.datum.axis,
			" · ",
			a(e.datum.value)
		] }),
		draw: (n) => {
			let r = Math.min(n.W, n.H) / 2 - 30;
			Vt(n, r, [
				.25,
				.5,
				.75,
				1
			], p);
			let i = t.map((t) => e.map((e, i) => Bt(n, Math.max(0, Math.min(l, t.values[i] ?? 0)) / l * r, p[i])));
			t.forEach((e, t) => {
				n.polygon(i[t], h(e.color), {
					mode: "texture",
					density: .28,
					id: e.id,
					alpha: .9
				});
			}), t.forEach((t, r) => {
				let a = h(t.color), o = i[r];
				n.polygon(o, a, {
					mode: "outline",
					id: t.id,
					alpha: 1
				}), o.forEach(([r, i], o) => {
					n.dot(r, i, a, {
						size: 1,
						id: t.id,
						white: .3
					}), n.hitPoint(t.id, {
						series: t,
						axis: e[o],
						value: Math.max(0, t.values[o] ?? 0)
					}, r, i, 12);
				});
			});
		}
	});
}
function Pt({ data: e, max: t, angleMax: n, angleLabels: r, angleFormat: i, height: a = 300, color: s = "teal", fill: c = !0, format: l = q, tooltip: p, "aria-label": m }) {
	let g = Math.max(1e-9, t ?? Math.max(0, ...e.map((e) => e.value))), _ = Math.max(1e-9, n ?? Math.max(1, ...e.map((e) => e.angle))), v = o(() => e.map((e) => ({
		datum: e,
		a: e.angle / _ * X,
		t: Math.max(0, Math.min(1, e.value / g))
	})), [
		e,
		_,
		g
	]), y = r ?? [
		0,
		.25,
		.5,
		.75
	].map((e) => e * _), b = (a - 8) / 2 - 6;
	return /* @__PURE__ */ d(Y, {
		height: a,
		sweep: "radial",
		field: 0,
		"aria-label": m,
		tooltip: (e) => p ? p(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label ?? `${q(e.datum.angle)}`,
			" · ",
			l(e.datum.value)
		] }),
		overlay: /* @__PURE__ */ d("div", {
			style: {
				position: "relative",
				width: "100%",
				height: "100%"
			},
			children: y.map((e) => {
				let t = e / _ * X;
				return /* @__PURE__ */ d("span", {
					style: {
						position: "absolute",
						left: `calc(50% + ${Math.sin(t) * b}px)`,
						top: `calc(50% - ${Math.cos(t) * b}px)`,
						transform: "translate(-50%, -50%)",
						color: "var(--dl-text-3)",
						fontSize: 11.5,
						whiteSpace: "nowrap"
					},
					children: i ? i(e) : `${q(e)}°`
				}, e);
			})
		}),
		draw: (e) => {
			let t = Math.min(e.W, e.H) / 2 - 20;
			Vt(e, t, [
				.25,
				.5,
				.75,
				1
			], [
				0,
				.25,
				.5,
				.75
			].map((e) => e * X));
			let n = h(s), r = v.map((n) => Bt(e, t * n.t, n.a));
			r.length !== 0 && (c && e.polygon(r, n, {
				mode: "texture",
				density: .22,
				id: "line",
				alpha: .85
			}), e.polyline([...r, r[0]], n, { id: "line" }), v.forEach((t, i) => {
				let [a, o] = r[i];
				e.dot(a, o, n, {
					size: 1,
					id: "line",
					white: .4
				}), e.hitPoint("line", t.datum, a, o, 10);
			}));
		}
	});
}
function Ft({ data: e, series: t, maxRadius: n, angleMax: r = 360, height: i = 300, color: a = "pink", size: s = 2, format: c = q, angleFormat: l = (e) => `${Math.round(e)}°`, tooltip: p, "aria-label": m }) {
	let g = Math.max(1e-9, n ?? Math.max(0, ...e.map((e) => e.radius))), _ = o(() => {
		let e = /* @__PURE__ */ new Map();
		for (let n of t ?? []) e.set(n.id, h(n.color));
		return e;
	}, [t]);
	return /* @__PURE__ */ d(Y, {
		height: i,
		sweep: "radial",
		field: 0,
		"aria-label": m,
		legend: t && t.length > 0 ? t.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})) : void 0,
		tooltip: (e) => p ? p(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label ?? t?.find((t) => t.id === e.datum.series)?.label ?? "Point",
			" · ",
			c(e.datum.radius),
			" at",
			" ",
			l(e.datum.angle)
		] }),
		draw: (t) => {
			let n = Math.min(t.W, t.H) / 2 - 20;
			Vt(t, n, [
				.25,
				.5,
				.75,
				1
			], [
				0,
				.25,
				.5,
				.75
			].map((e) => e * X));
			for (let i of e) {
				let e = i.angle / r * X, [o, c] = Bt(t, n * Math.max(0, Math.min(1, i.radius / g)), e), l = i.series ?? "points";
				t.dot(o, c, _.get(l) ?? h(a), {
					size: s,
					id: l,
					alpha: .95
				}), t.hitPoint(l, i, o, c, 9);
			}
		}
	});
}
var It = [
	"blue",
	"violet",
	"pink",
	"orange",
	"green",
	"teal",
	"yellow",
	"red"
];
function Lt({ data: e, max: t, height: n = 300, hole: r = .3, thickness: i = .68, legend: a = !0, centre: o, format: s = q, tooltip: c, "aria-label": l }) {
	let p = Math.max(1e-9, t ?? Math.max(0, ...e.map((e) => e.value)));
	return /* @__PURE__ */ d(Y, {
		height: n,
		sweep: "radial",
		field: 0,
		"aria-label": l,
		overlay: o,
		legend: a ? e.map((e, t) => ({
			id: e.label,
			label: e.label,
			color: e.color ?? It[t % It.length]
		})) : void 0,
		tooltip: (e) => c ? c(e.datum, Math.max(0, e.datum.value) / p) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			s(e.datum.value),
			" · ",
			Math.round(Math.max(0, e.datum.value) / p * 100),
			"%"
		] }),
		draw: (t) => {
			let n = Math.min(t.W, t.H) / 2 - 5, a = n * Math.min(.9, Math.max(0, r)), o = Math.max(1, e.length), s = (n - a) / o, c = h("slate");
			e.forEach((e, r) => {
				let o = n - r * s, l = Math.max(a, o - s * Math.min(1, Math.max(.2, i))), u = (l + o) / 2, d = h(e.color ?? It[r % It.length]), f = Math.max(0, Math.min(1, e.value / p)) * X;
				if (t.arc(.5, .5, l, o, 0, X, c, {
					mode: "solid",
					alpha: .07,
					id: e.label
				}), t.arc(.5, .5, l, o, 0, X, c, {
					mode: "outline",
					alpha: .25,
					dash: 3,
					id: e.label
				}), f > 0) {
					t.arc(.5, .5, l, o, 0, f, d, {
						mode: "solid",
						id: e.label
					});
					let [n, r] = Bt(t, u, f);
					t.dot(n, r, d, {
						size: 1,
						id: e.label,
						white: .45
					});
				}
				t.hitArc(e.label, e, .5, .5, l, o, 0, Math.max(f, 1e-4));
			});
		}
	});
}
function Rt({ data: e, height: t = 320, hole: n = .22, gapAngle: r = 1.5, innerShare: i = .4, legend: a = !0, centre: s, format: c = q, tooltip: l, "aria-label": p }) {
	let m = o(() => {
		let t = r * At, n = X - t * Math.max(0, e.length - 1), i = Math.max(1e-9, e.reduce((e, t) => e + t.children.reduce((e, t) => e + Math.max(0, t.value), 0), 0)), a = 0;
		return e.map((e) => {
			let r = e.children.reduce((e, t) => e + Math.max(0, t.value), 0), o = a, s = o + r / i * n;
			a = s + t;
			let c = o;
			return {
				parent: e,
				sum: r,
				a0: o,
				a1: s,
				children: e.children.map((e) => {
					let t = r > 0 ? Math.max(0, e.value) / r * (s - o) : 0, n = c, i = c + t;
					return c = i, {
						child: e,
						a0: n,
						a1: i
					};
				})
			};
		});
	}, [e, r]), g = Math.max(1e-9, m.reduce((e, t) => e + t.sum, 0));
	return /* @__PURE__ */ d(Y, {
		height: t,
		sweep: "radial",
		field: 0,
		"aria-label": p,
		overlay: s,
		legend: a ? e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})) : void 0,
		tooltip: (e) => l ? l(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.parent.label,
			e.datum.child ? ` · ${e.datum.child.label}` : "",
			" · ",
			c(e.datum.value),
			" ·",
			" ",
			Math.round(e.datum.share * 100),
			"%"
		] }),
		draw: (e) => {
			let t = Math.min(e.W, e.H) / 2 - 4, r = t * Math.min(.9, Math.max(0, n)), a = Math.max(2, e.pitch), o = r + (t - r) * Math.min(.8, Math.max(.1, i)), s = o + a;
			for (let n of m) {
				if (n.a1 <= n.a0) continue;
				let i = h(n.parent.color);
				e.arc(.5, .5, r, o, n.a0, n.a1, i, {
					mode: "solid",
					alpha: .82,
					id: n.parent.id
				}), e.arc(.5, .5, o - e.pitch, o, n.a0, n.a1, i, {
					mode: "solid",
					alpha: .9,
					white: .22,
					id: n.parent.id
				}), e.hitArc(n.parent.id, {
					parent: n.parent,
					value: n.sum,
					share: n.sum / g
				}, .5, .5, r, o, n.a0, n.a1);
				let a = Math.max(1, n.children.length);
				n.children.forEach(({ child: r, a0: o, a1: c }, l) => {
					let u = Math.min(.006, (c - o) / 6), d = o + u, f = c - u;
					if (f <= d) return;
					let p = a > 1 ? l / (a - 1) : .5;
					e.arc(.5, .5, s, t, d, f, i, {
						mode: "solid",
						alpha: .45 + .5 * p,
						id: n.parent.id
					}), e.arc(.5, .5, t - e.pitch, t, d, f, i, {
						mode: "solid",
						alpha: .9,
						white: .18,
						id: n.parent.id
					}), e.hitArc(n.parent.id, {
						parent: n.parent,
						child: r,
						value: Math.max(0, r.value),
						share: Math.max(0, r.value) / g
					}, .5, .5, s, t, d, f);
				});
			}
		}
	});
}
var zt = (e) => e < 0 ? 0 : e > 1 ? 1 : e;
function Bt(e, t, n) {
	return [.5 + t / e.W * Math.sin(n), .5 - t / e.H * Math.cos(n)];
}
function Vt(e, t, n, r) {
	let i = h("slate");
	for (let r of n) e.circle(.5, .5, t * r, i, {
		mode: "outline",
		dash: 2,
		alpha: .5
	});
	for (let n of r) {
		let [r, a] = Bt(e, t, n);
		e.line(.5, .5, r, a, i, {
			alpha: .32,
			dash: 3
		});
	}
}
// src/lib/charts/lines.tsx
function Ht(e, t = 6) {
	let n = e.length;
	if (n === 0) return {
		min: 0,
		max: 1,
		ticks: [],
		hideTicks: !0
	};
	if (n === 1) return {
		min: -.4,
		max: .4,
		ticks: [0],
		format: () => e[0] ?? ""
	};
	let r = Math.max(1, Math.round((n - 1) / Math.max(1, t - 1))), i = [];
	for (let e = 0; e < n; e += r) i.push(e);
	let a = i[i.length - 1] ?? 0;
	return a !== n - 1 && (n - 1 - a < r * .6 && i.pop(), i.push(n - 1)), {
		min: -.4,
		max: n - 1 + .4,
		ticks: i,
		format: (t) => e[Math.round(t)] ?? ""
	};
}
function Ut(e, t, n = .12, r = !1) {
	let [i, a] = J(e, n), o = r ? Math.min(0, i) : i;
	return {
		min: o,
		max: a > o ? a : o + 1,
		format: t
	};
}
function Wt(e, t, n) {
	return e.map((e, r) => [t(r), n(e)]);
}
function Gt(e, t, n, r, i, a) {
	let o = Math.max(10, a * e.W), s = e.px(r);
	e.hit(t, n, {
		kind: "column",
		x0: s - o / 2,
		x1: s + o / 2
	}, {
		x: s,
		y: e.py(i)
	});
}
function Kt({ data: e, color: t = "blue", height: n = 260, format: r = q, area: i = !0, fill: a = "texture", zero: s = !0, tooltip: c, "aria-label": l }) {
	let p = o(() => Ht(e.map((e) => e.label)), [e]), m = o(() => Ut(e.map((e) => e.value), r, .14, s), [
		e,
		r,
		s
	]), g = h(t);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: p,
		y: m,
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			r(e.datum.value)
		] }),
		draw: (t, n, r) => {
			let o = Wt(e.map((e) => e.value), n, r), s = e.length > 1 ? Math.abs(n(1) - n(0)) : 1;
			i && o.length > 1 && t.area(o, r(0), g, {
				mode: a,
				density: .34,
				id: "line"
			}), t.polyline(o, g, {
				id: "line",
				white: .12
			}), e.forEach((e, n) => {
				let r = o[n];
				if (!r) return;
				let i = t.hover?.datum === e;
				t.dot(r[0], r[1], g, {
					size: 2,
					id: "line",
					ring: i ? h("slate") : void 0
				}), Gt(t, "line", e, r[0], r[1], s), t.hitPoint("line", e, r[0], r[1], 9);
			});
		}
	});
}
function qt({ labels: e, series: t, height: n = 280, format: r = q, indexed: i = !1, endFocus: a = !0, tooltip: s, "aria-label": c }) {
	let l = o(() => {
		let n = t.map((e) => {
			let t = i ? e.values[0] ?? 0 : 1, n = t === 0 ? 1 : t;
			return e.values.map((e) => i ? e / n * 100 : e);
		});
		return {
			plotted: n,
			columns: e.map((e, r) => ({
				label: e,
				rows: t.map((e, t) => ({
					series: e,
					value: n[t]?.[r] ?? 0,
					raw: e.values[r] ?? 0
				}))
			}))
		};
	}, [
		e,
		t,
		i
	]), p = o(() => Ht(e), [e]), m = o(() => Ut(l.plotted.flat(), r, .14), [l, r]), g = o(() => t.map((e) => ({
		id: e.id,
		label: e.label,
		color: e.color
	})), [t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: p,
		y: m,
		legend: g,
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [/* @__PURE__ */ d("strong", { children: e.datum.label }), e.datum.rows.map((e) => /* @__PURE__ */ f("div", { children: [
			e.series.label,
			" · ",
			r(e.value),
			i ? ` (${r(e.raw)})` : ""
		] }, e.series.id))] }),
		draw: (e, n, r) => {
			t.forEach((t, i) => {
				let o = h(t.color), s = Wt(l.plotted[i] ?? [], n, r);
				e.polyline(s, o, {
					id: t.id,
					white: .14
				});
				let c = e.hover;
				s.forEach((n, r) => {
					let i = c?.id === t.id && c.datum === l.columns[r];
					e.dot(n[0], n[1], o, {
						size: i ? 2 : 1,
						alpha: .9,
						id: t.id,
						ring: i ? o : void 0
					});
				});
				let u = s[s.length - 1];
				u && a && e.dot(u[0], u[1], o, {
					size: 2,
					ring: o,
					id: t.id,
					white: .4
				});
			}), l.columns.forEach((i, a) => {
				t.forEach((t, o) => {
					let s = l.plotted[o]?.[a];
					s !== void 0 && e.hitPoint(t.id, i, n(a), r(s), 18);
				});
			});
		}
	});
}
function Jt({ data: e, window: t = 5, color: n = "teal", height: r = 260, format: i = q, tooltip: a, "aria-label": s }) {
	let c = o(() => e.map((n, r) => {
		if (r + 1 < t) return {
			...n,
			average: null
		};
		let i = 0;
		for (let n = r - t + 1; n <= r; n++) i += e[n]?.value ?? 0;
		return {
			...n,
			average: i / t
		};
	}), [e, t]), l = o(() => Ht(c.map((e) => e.label)), [c]), p = o(() => Ut(c.map((e) => e.value), i, .14), [c, i]), m = h(n), g = o(() => [{
		id: "raw",
		label: "Observed",
		color: "slate"
	}, {
		id: "avg",
		label: `${t}-point mean`,
		color: n
	}], [t, n]);
	return /* @__PURE__ */ d(Y, {
		height: r,
		x: l,
		y: p,
		legend: g,
		"aria-label": s,
		tooltip: (e) => a ? a(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			i(e.datum.value),
			e.datum.average !== null && ` · mean ${i(e.datum.average)}`
		] }),
		draw: (e, t, n) => {
			let r = Wt(c.map((e) => e.value), t, n);
			e.polyline(r, h("slate"), {
				id: "raw",
				alpha: .55,
				dash: 2
			}), r.forEach((t) => e.dot(t[0], t[1], h("slate"), {
				size: 1,
				alpha: .8,
				id: "raw"
			}));
			let i = c.map((e, r) => e.average === null ? null : [t(r), n(e.average)]).filter((e) => e !== null);
			e.polyline(i, m, {
				id: "avg",
				white: .16
			}), i.forEach((t) => e.dot(t[0], t[1], m, {
				size: 2,
				id: "avg"
			})), c.forEach((i, a) => {
				let o = r[a];
				o && (e.hitPoint("raw", i, o[0], o[1], 12), i.average !== null && e.hitPoint("avg", i, t(a), n(i.average), 12));
			});
		}
	});
}
function Yt({ data: e, aLabel: t = "This period", bLabel: n = "Baseline", color: r = "blue", comparisonColor: i = "slate", positiveColor: a = "green", negativeColor: s = "red", height: c = 280, format: l = q, tooltip: p, "aria-label": m }) {
	let g = o(() => {
		let t = [];
		e.forEach((n, r) => {
			let i = e[r - 1];
			if (i) {
				let e = i.a - i.b, a = n.a - n.b;
				if (e !== 0 && a !== 0 && e < 0 != a < 0) {
					let o = e / (e - a);
					t.push({
						x: r - 1 + o,
						a: i.a + (n.a - i.a) * o,
						b: i.b + (n.b - i.b) * o
					});
				}
			}
			t.push({
				x: r,
				a: n.a,
				b: n.b
			});
		});
		let n = [];
		for (let e = 1; e < t.length; e++) {
			let r = t[e - 1], i = t[e], a = r.a + i.a >= r.b + i.b ? 1 : -1, o = n[n.length - 1];
			o && o.sign === a ? o.pts.push(i) : n.push({
				sign: a,
				pts: [r, i]
			});
		}
		return n;
	}, [e]), _ = o(() => Ht(e.map((e) => e.label)), [e]), v = o(() => Ut(e.flatMap((e) => [e.a, e.b]), l, .16), [e, l]), y = o(() => [
		{
			id: "primary",
			label: t,
			color: r
		},
		{
			id: "comparison",
			label: n,
			color: i
		},
		{
			id: "positive",
			label: `${t} above`,
			color: a
		},
		{
			id: "negative",
			label: `${t} below`,
			color: s
		}
	], [
		t,
		n,
		r,
		i,
		a,
		s
	]);
	return /* @__PURE__ */ d(Y, {
		height: c,
		x: _,
		y: v,
		legend: y,
		"aria-label": m,
		tooltip: (e) => p ? p(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			t,
			" ",
			l(e.datum.a),
			" · ",
			n,
			" ",
			l(e.datum.b)
		] }),
		draw: (t, n, o) => {
			let c = e.length > 1 ? Math.abs(n(1) - n(0)) : 1;
			for (let e of g) {
				let r = e.pts.map((e) => [n(e.x), o(Math.max(e.a, e.b))]), i = e.pts.map((e) => [n(e.x), o(Math.min(e.a, e.b))]), c = e.sign > 0 ? "positive" : "negative";
				t.area(r, i, h(e.sign > 0 ? a : s), {
					mode: "texture",
					density: .45,
					id: c
				});
			}
			t.polyline(Wt(e.map((e) => e.b), n, o), h(i), {
				id: "comparison",
				dash: 2,
				alpha: .8
			});
			let l = Wt(e.map((e) => e.a), n, o);
			t.polyline(l, h(r), {
				id: "primary",
				white: .14
			}), e.forEach((e, n) => {
				let i = l[n];
				if (!i) return;
				let a = t.hover?.datum === e;
				t.dot(i[0], i[1], h(r), {
					size: a ? 2 : 1,
					id: "primary",
					ring: a ? h(r) : void 0
				}), Gt(t, "primary", e, i[0], i[1], c);
			});
		}
	});
}
function Xt({ data: e, color: t = "violet", bandColor: n = "violet", valueLabel: r = "Mean", bandLabel: i = "Interval", height: a = 260, format: s = q, tooltip: c, "aria-label": l }) {
	let p = o(() => Ht(e.map((e) => e.label)), [e]), m = o(() => Ut(e.flatMap((e) => [
		e.lo,
		e.hi,
		e.value
	]), s, .12), [e, s]), g = h(t), _ = o(() => [{
		id: "value",
		label: r,
		color: t
	}, {
		id: "band",
		label: i,
		color: n
	}], [
		r,
		i,
		t,
		n
	]);
	return /* @__PURE__ */ d(Y, {
		height: a,
		x: p,
		y: m,
		legend: _,
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			s(e.datum.value),
			" (",
			s(e.datum.lo),
			"–",
			s(e.datum.hi),
			")"
		] }),
		draw: (t, r, i) => {
			let a = e.length > 1 ? Math.abs(r(1) - r(0)) : 1;
			t.area(Wt(e.map((e) => e.hi), r, i), Wt(e.map((e) => e.lo), r, i), h(n), {
				mode: "texture",
				density: .4,
				id: "band"
			});
			let o = Wt(e.map((e) => e.value), r, i);
			t.polyline(o, g, {
				id: "value",
				white: .14
			}), e.forEach((e, n) => {
				let r = o[n];
				if (!r) return;
				let i = t.hover?.datum === e;
				t.dot(r[0], r[1], g, {
					size: i ? 2 : 1,
					id: "value",
					ring: i ? g : void 0
				}), Gt(t, "value", e, r[0], r[1], a);
			});
		}
	});
}
function Zt({ data: e, annotations: t, color: n = "orange", height: r = 260, format: i = q, below: a = !1, tooltip: s, "aria-label": c }) {
	let l = o(() => Ht(e.map((e) => e.label)), [e]), p = o(() => Ut(e.map((e) => e.value), i, .2, !0), [e, i]), m = o(() => bt(l), [l]), g = o(() => bt(p, !0), [p]), _ = h(n), v = /* @__PURE__ */ d("div", {
		style: {
			position: "absolute",
			inset: 0
		},
		children: t.map((t) => {
			let n = e[t.index];
			if (!n) return null;
			let r = m(t.index), i = g(n.value), o = a || i < .22, s = r < .1 ? "0%" : r > .9 ? "-100%" : "-50%";
			return /* @__PURE__ */ d("span", {
				style: {
					position: "absolute",
					left: `${r * 100}%`,
					top: `${i * 100}%`,
					transform: `translate(${s}, ${o ? "9px" : "calc(-100% - 9px)"})`,
					maxWidth: 140,
					padding: "2px 6px",
					borderRadius: 6,
					background: "var(--dl-raised)",
					boxShadow: "inset 0 0 0 1px var(--dl-edge-strong)",
					color: "var(--dl-text-1)",
					font: "500 10px/1.35 var(--dl-font)",
					whiteSpace: "nowrap"
				},
				children: t.label
			}, `${t.index}-${t.label}`);
		})
	});
	return /* @__PURE__ */ d(Y, {
		height: r,
		x: l,
		y: p,
		overlay: v,
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			i(e.datum.value)
		] }),
		draw: (n, r, i) => {
			let a = e.length > 1 ? Math.abs(r(1) - r(0)) : 1, o = Wt(e.map((e) => e.value), r, i);
			n.polyline(o, _, {
				id: "line",
				white: .14
			});
			let s = new Map(t.map((e) => [e.index, e]));
			e.forEach((e, t) => {
				let r = o[t];
				if (!r) return;
				let i = n.hover?.datum === e, c = s.has(t);
				n.dot(r[0], r[1], _, {
					size: c ? 2 : 1,
					id: "line",
					ring: c || i ? _ : void 0,
					white: c ? .35 : .1
				}), Gt(n, "line", e, r[0], r[1], a), n.hitPoint("line", e, r[0], r[1], 9);
			});
		}
	});
}
// src/lib/charts/stacked.tsx
function Qt(e, t = 6) {
	let n = e.length;
	if (n === 0) return {
		min: 0,
		max: 1,
		ticks: [],
		hideTicks: !0
	};
	if (n === 1) return {
		min: -.4,
		max: .4,
		ticks: [0],
		format: () => e[0] ?? ""
	};
	let r = Math.max(1, Math.round((n - 1) / Math.max(1, t - 1))), i = [];
	for (let e = 0; e < n; e += r) i.push(e);
	let a = i[i.length - 1] ?? 0;
	return a !== n - 1 && (n - 1 - a < r * .6 && i.pop(), i.push(n - 1)), {
		min: -.4,
		max: n - 1 + .4,
		ticks: i,
		format: (t) => e[Math.round(t)] ?? ""
	};
}
function $t(e, t, n) {
	return e.map((e, r) => [t(r), n(e)]);
}
function Z(e) {
	return `${Math.round(e * 100)}%`;
}
function en(e) {
	let t = e.map((e) => -e / 2);
	return t.map((e, n) => {
		let r = 0, i = 0;
		for (let e = -2; e <= 2; e++) {
			let a = t[n + e];
			if (a === void 0) continue;
			let o = 3 - Math.abs(e);
			r += a * o, i += o;
		}
		return i ? r / i : 0;
	});
}
function tn(e, t) {
	let n = [...e].sort((e, n) => t(n) - t(e)), r = [];
	return n.forEach((e, t) => {
		t % 2 == 0 ? r.push(e) : r.unshift(e);
	}), r;
}
function nn({ labels: e, series: t, height: n = 280, format: r = q, fill: i = "texture", tooltip: a, "aria-label": s }) {
	let c = o(() => {
		let n = e.length, r = t.map(() => Array(n).fill(0)), i = t.map(() => Array(n).fill(0)), a = Array(n).fill(0);
		for (let e = 0; e < n; e++) {
			let n = 0;
			t.forEach((t, a) => {
				let o = Math.max(0, t.values[e] ?? 0);
				r[a][e] = n, n += o, i[a][e] = n;
			}), a[e] = n;
		}
		return {
			bottoms: r,
			tops: i,
			totals: a
		};
	}, [e.length, t]), l = o(() => e.map((e, n) => {
		let r = c.totals[n] ?? 0;
		return {
			label: e,
			total: r,
			parts: t.map((e) => {
				let t = Math.max(0, e.values[n] ?? 0);
				return {
					id: e.id,
					label: e.label,
					color: e.color,
					value: t,
					share: r ? t / r : 0
				};
			})
		};
	}), [
		e,
		t,
		c
	]), p = o(() => Qt(e), [e]), m = o(() => ({
		min: 0,
		max: Math.max(1e-9, ...c.totals),
		format: r
	}), [c, r]), g = o(() => t.map((e) => ({
		id: e.id,
		label: e.label,
		color: e.color
	})), [t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: p,
		y: m,
		legend: g,
		"aria-label": s,
		tooltip: (e) => a ? a(e.datum) : /* @__PURE__ */ f(u, { children: [/* @__PURE__ */ f("strong", { children: [
			e.datum.label,
			" · ",
			r(e.datum.total)
		] }), e.datum.parts.map((e) => /* @__PURE__ */ f("div", { children: [
			e.label,
			" · ",
			r(e.value),
			" (",
			Z(e.share),
			")"
		] }, e.id))] }),
		draw: (n, r, a) => {
			let o = e.length > 1 ? Math.abs(r(1) - r(0)) : 1;
			t.forEach((e, t) => {
				let o = h(e.color), s = $t(c.tops[t] ?? [], r, a), l = $t(c.bottoms[t] ?? [], r, a);
				n.area(s, l, o, {
					mode: i,
					density: .4,
					id: e.id
				});
			}), t.forEach((e, t) => {
				n.polyline($t(c.tops[t] ?? [], r, a), h(e.color), {
					id: e.id,
					white: .2,
					alpha: .95
				});
			}), l.forEach((e, i) => {
				let s = r(i) - o / 2, l = r(i) + o / 2;
				t.forEach((t, r) => {
					let o = c.tops[r]?.[i] ?? 0, u = c.bottoms[r]?.[i] ?? 0;
					o <= u || n.hitRect(t.id, e, s, a(o), l, a(u));
				});
			});
		}
	});
}
var rn = [
	{
		id: "strongly-disagree",
		label: "Strongly disagree",
		color: "red"
	},
	{
		id: "disagree",
		label: "Disagree",
		color: "orange"
	},
	{
		id: "neutral",
		label: "Neutral",
		color: "slate"
	},
	{
		id: "agree",
		label: "Agree",
		color: "teal"
	},
	{
		id: "strongly-agree",
		label: "Strongly agree",
		color: "green"
	}
];
function an({ data: e, categories: t = rn, height: n = 280, format: r = q, tooltip: i, "aria-label": a }) {
	let s = o(() => {
		let n = Math.floor(t.length / 2), r = e.map((e) => {
			let r = t.map((t, n) => Math.max(0, e.values[n] ?? 0)), i = r.reduce((e, t) => e + t, 0) || 1, a = r.map((e) => e / i), o = (a[n] ?? 0) / 2, s = [{
				i: n,
				x0: -o,
				x1: o
			}], c = -o;
			for (let e = n - 1; e >= 0; e--) {
				let t = a[e] ?? 0;
				s.push({
					i: e,
					x0: c - t,
					x1: c
				}), c -= t;
			}
			let l = o;
			for (let e = n + 1; e < t.length; e++) {
				let t = a[e] ?? 0;
				s.push({
					i: e,
					x0: l,
					x1: l + t
				}), l += t;
			}
			return {
				datum: e,
				counts: r,
				shares: a,
				segs: s,
				half: Math.max(-c, l)
			};
		});
		return {
			rows: r,
			maxHalf: Math.max(.5, ...r.map((e) => e.half))
		};
	}, [e, t]), c = o(() => ({
		min: -s.maxHalf,
		max: s.maxHalf,
		format: (e) => Z(Math.abs(e))
	}), [s]), l = o(() => ({
		type: "band",
		domain: e.map((e) => e.label),
		padding: .3
	}), [e]), p = o(() => t.map((e) => ({
		id: e.id,
		label: e.label,
		color: e.color
	})), [t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: c,
		y: l,
		sweep: "x",
		legend: p,
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.question,
			" · ",
			e.datum.category,
			" · ",
			r(e.datum.value),
			" (",
			Z(e.datum.share),
			")"
		] }),
		draw: (e, n, r) => {
			for (let i of s.rows) {
				let a = r.start(i.datum.label), o = a + r.bandwidth;
				for (let r of i.segs) {
					let s = t[r.i];
					if (!s) continue;
					let c = h(s.color);
					e.rect(n(r.x0), a, n(r.x1), o, c, {
						mode: "solid",
						alpha: .9,
						id: s.id
					}), e.hitRect(s.id, {
						question: i.datum.label,
						category: s.label,
						color: s.color,
						value: i.counts[r.i] ?? 0,
						share: i.shares[r.i] ?? 0
					}, n(r.x0), a, n(r.x1), o);
				}
				let s = i.segs.reduce((e, t) => t.x0 < e.x0 ? t : e), c = i.segs.reduce((e, t) => t.x1 > e.x1 ? t : e), l = t[s.i], u = t[c.i];
				l && e.line(n(s.x0), a, n(s.x0), o, h(l.color), {
					white: .5,
					alpha: 1
				}), u && e.line(n(c.x1), a, n(c.x1), o, h(u.color), {
					white: .5,
					alpha: 1
				});
			}
			e.line(n(0), 0, n(0), 1, h("slate"), {
				dash: 2,
				alpha: .75
			});
		}
	});
}
function on({ labels: e, series: t, height: n = 280, format: r = q, tooltip: i, "aria-label": a }) {
	let s = o(() => {
		let n = e.map((e, n) => t.reduce((e, t) => e + Math.max(0, t.values[n] ?? 0), 0));
		return {
			totals: n,
			segments: e.map((e, r) => t.map((t) => {
				let i = Math.max(0, t.values[r] ?? 0), a = n[r] ?? 0;
				return {
					label: e,
					series: t.label,
					color: t.color,
					value: i,
					total: a,
					share: a ? i / a : 0
				};
			}))
		};
	}, [e, t]), c = o(() => ({
		type: "band",
		domain: e,
		padding: .3
	}), [e]), l = o(() => ({
		min: 0,
		max: 1,
		format: Z
	}), []), p = o(() => t.map((e) => ({
		id: e.id,
		label: e.label,
		color: e.color
	})), [t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: c,
		y: l,
		sweep: "y",
		legend: p,
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			e.datum.series,
			" · ",
			Z(e.datum.share),
			" (",
			r(e.datum.value),
			" of ",
			r(e.datum.total),
			")"
		] }),
		draw: (n, r, i) => {
			e.forEach((e, a) => {
				let o = r.start(e), c = o + r.bandwidth, l = s.totals[a] ?? 0, u = 0, d = [0];
				t.forEach((e, t) => {
					let r = s.segments[a]?.[t];
					if (!r) return;
					let f = Math.max(0, e.values[a] ?? 0), p = l ? f / l : 0, m = h(e.color);
					n.rect(o, i(u), c, i(u + p), m, {
						mode: "solid",
						alpha: .9,
						id: e.id
					}), n.hitRect(e.id, r, o, i(u), c, i(u + p)), u += p, d.push(u);
				});
				for (let e of d) n.line(o, i(e), c, i(e), h("slate"), {
					alpha: e >= 1 ? .9 : .5,
					white: e >= 1 ? .5 : .3
				});
			});
		}
	});
}
function sn({ labels: e, series: t, height: n = 280, format: r = q, fill: i = "solid", tooltip: a, "aria-label": s }) {
	let c = o(() => {
		let n = tn(t, (e) => e.values.reduce((e, t) => e + Math.max(0, t), 0)), r = e.length, i = e.map((e, n) => t.reduce((e, t) => e + Math.max(0, t.values[n] ?? 0), 0)), a = en(i), o = n.map(() => Array(r).fill(0)), s = n.map(() => Array(r).fill(0)), c = 0, l = 0;
		for (let e = 0; e < r; e++) {
			let t = a[e] ?? 0;
			c = Math.min(c, t), n.forEach((n, r) => {
				o[r][e] = t, t += Math.max(0, n.values[e] ?? 0), s[r][e] = t;
			}), l = Math.max(l, t);
		}
		let u = e.map((e, n) => {
			let r = i[n] ?? 0;
			return {
				label: e,
				parts: t.map((e) => {
					let t = Math.max(0, e.values[n] ?? 0);
					return {
						id: e.id,
						label: e.label,
						color: e.color,
						value: t,
						share: r ? t / r : 0
					};
				})
			};
		});
		return {
			ordered: n,
			bottoms: o,
			tops: s,
			lo: c,
			hi: l,
			columns: u
		};
	}, [e, t]), l = o(() => Qt(e), [e]), p = o(() => {
		let e = (c.hi - c.lo || 1) * .04;
		return {
			min: c.lo - e,
			max: c.hi + e,
			ticks: [],
			hideTicks: !0
		};
	}, [c]), m = o(() => t.map((e) => ({
		id: e.id,
		label: e.label,
		color: e.color
	})), [t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: l,
		y: p,
		legend: m,
		"aria-label": s,
		tooltip: (e) => a ? a(e.datum) : /* @__PURE__ */ f(u, { children: [/* @__PURE__ */ d("strong", { children: e.datum.label }), e.datum.parts.map((e) => /* @__PURE__ */ f("div", { children: [
			e.label,
			" · ",
			r(e.value),
			" (",
			Z(e.share),
			")"
		] }, e.id))] }),
		draw: (t, n, r) => {
			let a = e.length > 1 ? Math.abs(n(1) - n(0)) : 1;
			c.ordered.forEach((e, a) => {
				let o = h(e.color), s = $t(c.tops[a] ?? [], n, r), l = $t(c.bottoms[a] ?? [], n, r);
				t.area(s, l, o, {
					mode: i,
					density: .35,
					id: e.id
				});
			}), c.ordered.forEach((e, i) => {
				t.polyline($t(c.tops[i] ?? [], n, r), h(e.color), {
					id: e.id,
					white: .16,
					alpha: .9
				});
			}), c.columns.forEach((e, i) => {
				let o = n(i) - a / 2, s = n(i) + a / 2;
				c.ordered.forEach((n, a) => {
					let l = c.tops[a]?.[i] ?? 0, u = c.bottoms[a]?.[i] ?? 0;
					l <= u || t.hitRect(n.id, e, o, r(l), s, r(u));
				});
			});
		}
	});
}
function cn({ data: e, color: t = "teal", height: n = 300, format: r = q, tooltip: i, "aria-label": a }) {
	let s = o(() => ({
		type: "band",
		domain: e.map((e) => e.label),
		padding: 0
	}), [e]), c = o(() => bt(s), [s]), l = Math.max(1e-9, ...e.map((e) => Math.max(0, e.value))), p = /* @__PURE__ */ d("div", {
		style: {
			position: "absolute",
			inset: 0
		},
		children: e.map((t, n) => {
			let i = e[n - 1], a = i ? Math.max(0, t.value) / Math.max(1e-9, Math.max(0, i.value)) : 1, o = c.start(t.label) + c.bandwidth / 2;
			return /* @__PURE__ */ f("span", {
				style: {
					position: "absolute",
					left: "50%",
					top: `${o * 100}%`,
					transform: "translate(-50%, -50%)",
					padding: "2px 6px",
					borderRadius: 6,
					background: "var(--dl-raised)",
					boxShadow: "inset 0 0 0 1px var(--dl-edge-strong)",
					color: "var(--dl-text-1)",
					font: "500 10px/1.35 var(--dl-mono)",
					whiteSpace: "nowrap"
				},
				children: [
					r(t.value),
					" · ",
					Z(a)
				]
			}, t.label);
		})
	});
	return /* @__PURE__ */ d(Y, {
		height: n,
		y: s,
		sweep: "y",
		overlay: p,
		"aria-label": a,
		tooltip: (t) => {
			let n = e.indexOf(t.datum), a = n > 0 ? e[n - 1] ?? null : null, o = a ? Math.max(0, t.datum.value) / Math.max(1e-9, Math.max(0, a.value)) : 1;
			return i ? i(t.datum, a) : /* @__PURE__ */ f(u, { children: [
				t.datum.label,
				" · ",
				r(t.datum.value),
				" · ",
				Z(o),
				" of ",
				a ? a.label.toLowerCase() : "entry"
			] });
		},
		draw: (n) => {
			e.forEach((r, i) => {
				let a = c.start(r.label), o = a + c.bandwidth, s = Math.max(0, r.value) / l * .92, u = e[i + 1], d = u ? Math.max(0, u.value) / l * .92 : s, f = h(r.color ?? t), p = `stage-${i}`;
				n.polygon([
					[.5 - s / 2, a],
					[.5 + s / 2, a],
					[.5 + d / 2, o],
					[.5 - d / 2, o]
				], f, {
					mode: "texture",
					density: .45,
					id: p
				}), n.line(.5 - s / 2, a, .5 + s / 2, a, f, {
					white: .4,
					alpha: 1,
					id: p
				}), n.hitRect(p, r, 0, a, 1, o);
			});
		}
	});
}
var ln = [
	"blue",
	"teal",
	"violet",
	"orange",
	"pink",
	"green",
	"yellow",
	"slate"
];
function un({ data: e, columns: t = 10, height: n = 280, format: r = q, tooltip: i, "aria-label": a }) {
	let s = Math.max(1, Math.round(t)), c = Math.ceil(100 / s), l = o(() => {
		let t = e.reduce((e, t) => e + Math.max(0, t.value), 0) || 1, n = 0, r = 0;
		return { groups: e.map((e, i) => {
			n += Math.max(0, e.value);
			let a = Math.round(n / t * (s * c)), o = Math.max(0, a - r);
			return r = a, {
				label: e.label,
				color: e.color ?? ln[i % ln.length],
				value: e.value,
				units: o,
				share: Math.max(0, e.value) / t
			};
		}) };
	}, [
		e,
		s,
		c
	]), p = o(() => l.groups.map((e) => ({
		id: e.label,
		label: e.label,
		color: e.color
	})), [l]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		field: 0,
		"aria-label": a,
		legend: l.groups.length > 1 ? p : void 0,
		tooltip: (e) => i ? i(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			r(e.datum.value),
			" · ",
			e.datum.units,
			" units (",
			Z(e.datum.share),
			")"
		] }),
		draw: (e) => {
			let t = Math.min(e.W / s, e.H / c), n = (e.W - t * s) / 2, r = (e.H - t * c) / 2, i = 0;
			for (let a of l.groups) {
				let o = h(a.color);
				for (let l = 0; l < a.units; l++) {
					let l = i % s, u = Math.floor(i / s), d = n + (l + .5) * t, f = r + (c - 1 - u + .5) * t;
					e.dot(d / e.W, f / e.H, o, {
						size: 3,
						id: a.label,
						white: .12
					}), e.hitPoint(a.label, {
						...a,
						unit: i
					}, d / e.W, f / e.H, Math.max(6, t * .4)), i++;
				}
			}
		}
	});
}
var dn = [
	"blue",
	"teal",
	"violet",
	"orange",
	"pink",
	"green"
];
function fn({ data: e, colors: t = dn, height: n = 300, format: r = q, tooltip: i, "aria-label": a }) {
	let s = o(() => {
		let n = /* @__PURE__ */ new Map();
		for (let r of e) for (let e of r.parts) n.has(e.label) || n.set(e.label, e.color ?? t[n.size % t.length] ?? "blue");
		let r = e.reduce((e, t) => e + t.parts.reduce((e, t) => e + Math.max(0, t.value), 0), 0) || 1, i = 0;
		return {
			columns: e.map((e) => {
				let t = e.parts.reduce((e, t) => e + Math.max(0, t.value), 0), a = i, o = i + t / r;
				i = o;
				let s = 0;
				return {
					datum: e,
					total: t,
					x0: a,
					x1: o,
					cells: e.parts.map((e) => {
						let r = t ? Math.max(0, e.value) / t : 0, i = s, c = s + r;
						return s += r, {
							part: e,
							share: r,
							x0: a,
							x1: o,
							y0: i,
							y1: c,
							color: n.get(e.label) ?? "blue"
						};
					})
				};
			}),
			grand: r,
			palette: [...n.entries()].map(([e, t]) => ({
				label: e,
				color: t
			}))
		};
	}, [e, t]), c = o(() => ({
		min: 0,
		max: 1,
		format: Z
	}), []), l = o(() => s.palette.map((e) => ({
		id: e.label,
		label: e.label,
		color: e.color
	})), [s]), p = /* @__PURE__ */ d("div", {
		style: {
			position: "absolute",
			inset: 0
		},
		children: s.columns.map((e) => {
			let t = e.x1 - e.x0;
			return /* @__PURE__ */ f("span", {
				style: {
					position: "absolute",
					left: `${(e.x0 + e.x1) / 2 * 100}%`,
					top: "100%",
					transform: "translate(-50%, calc(-100% - 4px))",
					padding: "2px 5px",
					borderRadius: 5,
					background: "var(--dl-raised)",
					boxShadow: "inset 0 0 0 1px var(--dl-edge-strong)",
					color: "var(--dl-text-1)",
					font: "500 10px/1.3 var(--dl-font)",
					whiteSpace: "nowrap"
				},
				children: [
					e.datum.label,
					" · ",
					Z(t)
				]
			}, e.datum.label);
		})
	});
	return /* @__PURE__ */ d(Y, {
		height: n,
		y: c,
		overlay: p,
		legend: l,
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.column,
			" · ",
			e.datum.part,
			" · ",
			r(e.datum.value),
			" (",
			Z(e.datum.partShare),
			" of column)"
		] }),
		draw: (e, t, n) => {
			let r = 1 / Math.max(1, e.cols - 1), i = 1 / Math.max(1, e.rows - 1);
			for (let a of s.columns) for (let o of a.cells) {
				let c = h(o.color), l = t(o.x0) + r, u = t(o.x1) - r, d = Math.min(n(o.y0), n(o.y1)) + i, f = Math.max(n(o.y0), n(o.y1)) - i;
				e.rect(l, d, u, f, c, {
					mode: "solid",
					alpha: .9,
					id: o.part.label
				}), e.hitRect(o.part.label, {
					column: a.datum.label,
					part: o.part.label,
					color: o.color,
					value: o.part.value,
					columnShare: a.total / s.grand,
					partShare: o.share
				}, l, d, u, f);
			}
		}
	});
}
// src/lib/charts/intervals.tsx
var pn = (e) => new Date(e).toLocaleDateString("en-GB", {
	day: "numeric",
	month: "short"
}), mn = (e, t) => `${e >= 0 ? "+" : ""}${t(e)}`, hn = (e) => e < 0 ? 0 : e > 1 ? 1 : e;
function gn({ data: e, height: t = 260, min: n, max: r, upColor: i = "green", downColor: a = "red", format: o = q, tooltip: s, "aria-label": c }) {
	let [l, p] = J(e.flatMap((e) => [e.open, e.close]), .05);
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			min: n ?? l,
			max: r ?? p,
			format: o
		},
		y: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .3
		},
		sweep: "x",
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			o(e.datum.open),
			" → ",
			o(e.datum.close),
			" (",
			mn(e.datum.close - e.datum.open, o),
			")"
		] }),
		draw: (t, n, r) => {
			for (let o of e) {
				let e = r.start(o.label), s = e + r.bandwidth * .22, c = e + r.bandwidth * .78, l = h(o.close >= o.open ? i : a);
				t.rect(n(o.open), s, n(o.close), c, l, {
					id: o.label,
					mode: "solid"
				}), t.line(n(o.close), s, n(o.close), c, l, {
					id: o.label,
					white: .55,
					alpha: 1
				}), t.hitRect(o.label, o, n(o.open), s, n(o.close), c);
			}
		}
	});
}
var _n = [
	"teal",
	"blue",
	"violet",
	"orange",
	"pink"
];
function vn({ tasks: e, domain: t, height: n = 300, colors: r = _n, ticks: i, format: a = pn, tooltip: o, "aria-label": s }) {
	let { ids: c, labels: l, groupColor: p, legend: m, links: g, t0: _, t1: v, tickList: y } = yn(e, t, r, i);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: _,
			max: v,
			ticks: y,
			format: a
		},
		y: {
			type: "band",
			domain: c,
			padding: .24,
			format: (e) => l.get(String(e)) ?? String(e)
		},
		sweep: "x",
		legend: m.length > 0 ? m : void 0,
		"aria-label": s,
		tooltip: (e) => {
			let t = e.datum;
			return o ? o(t) : /* @__PURE__ */ f(u, { children: [
				t.label,
				" · ",
				a(t.start),
				" → ",
				a(t.end),
				t.progress !== void 0 && /* @__PURE__ */ f(u, { children: [
					" · ",
					Math.round(hn(t.progress) * 100),
					"% done"
				] }),
				t.dependsOn && t.dependsOn.length > 0 && /* @__PURE__ */ f(u, { children: [" · after ", t.dependsOn.map((e) => l.get(e) ?? e).join(", ")] })
			] });
		},
		draw: (t, n, r) => {
			let i = h("slate");
			for (let { from: e, to: a } of g) {
				let o = n(e.end), s = r(e.id), c = n(a.start), l = r(a.id), u = c > o + .02 ? (o + c) / 2 : Math.min(1, Math.max(o, c) + .03);
				t.polyline([
					[o, s],
					[u, s],
					[u, l],
					[c, l]
				], i, {
					alpha: .6,
					dash: 2
				});
				let d = c >= u ? 1 : -1, f = 6 / t.W, p = 5 / t.H;
				t.line(c, l, c - d * f, l - p, i, { alpha: .8 }), t.line(c, l, c - d * f, l + p, i, { alpha: .8 });
			}
			for (let i of e) {
				let e = h(i.group ? p.get(i.group) : void 0, "teal"), a = i.group ?? i.id, o = r(i.id), s = Math.max(.012, r.bandwidth * .27), c = n(i.start), l = n(i.end), u = c + (l - c) * hn(i.progress ?? 1);
				t.rect(c, o - s, l, o + s, e, {
					id: a,
					mode: "texture",
					density: .24
				}), t.rect(c, o - s, u, o + s, e, {
					id: a,
					mode: "solid"
				}), t.line(u, o - s, u, o + s, e, {
					id: a,
					white: .6,
					alpha: 1
				}), t.hitRect(a, i, c, o - s, l, o + s);
			}
		}
	});
}
function yn(e, t, n, r) {
	let i = e.map((e) => e.id), a = new Map(e.map((e) => [e.id, e.label])), o = new Map(e.map((e) => [e.id, e])), s = /* @__PURE__ */ new Map(), c = [];
	for (let t of e) {
		if (!t.group || s.has(t.group)) continue;
		let e = n[c.length % Math.max(1, n.length)] ?? "teal";
		s.set(t.group, e), c.push({
			id: t.group,
			label: t.group,
			color: e
		});
	}
	let l = [];
	for (let t of e) for (let e of t.dependsOn ?? []) {
		let n = o.get(e);
		n && l.push({
			from: n,
			to: t
		});
	}
	let [u, d] = t ?? J(e.flatMap((e) => [e.start, e.end]), .02);
	return {
		ids: i,
		labels: a,
		groupColor: s,
		legend: c,
		links: l,
		t0: u,
		t1: d,
		tickList: r ?? Array.from({ length: 5 }, (e, t) => u + (d - u) * t / 4)
	};
}
function bn({ data: e, height: t = 260, color: n = "blue", format: r = q, tooltip: i, "aria-label": a }) {
	let [o, s] = J(e.flatMap((e) => [e.low, e.high]), .1);
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .32
		},
		y: {
			min: o,
			max: s,
			format: r
		},
		sweep: "y",
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			r(e.datum.value),
			" (",
			r(e.datum.low),
			"–",
			r(e.datum.high),
			")"
		] }),
		draw: (t, r, i) => {
			for (let a of e) {
				let e = h(n), o = r(a.label), s = r.bandwidth * .2, c = i(a.low), l = i(a.high);
				t.line(o, c, o, l, e, {
					id: a.label,
					alpha: .6
				}), t.line(o - s, c, o + s, c, e, {
					id: a.label,
					alpha: .9
				}), t.line(o - s, l, o + s, l, e, {
					id: a.label,
					alpha: .9
				}), t.dot(o, i(a.value), e, {
					id: a.label,
					size: 3,
					white: .3
				}), t.hitRect(a.label, a, o - s, l, o + s, c), t.hitPoint(a.label, a, o, i(a.value), 14);
			}
		}
	});
}
function xn({ data: e, height: t = 260, upColor: n = "green", downColor: r = "red", format: i = q, tooltip: a, "aria-label": o }) {
	let [s, c] = J(e.flatMap((e) => [e.low, e.high]), .05);
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .3
		},
		y: {
			min: s,
			max: c,
			format: i
		},
		sweep: "y",
		"aria-label": o,
		tooltip: (e) => a ? a(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · O ",
			i(e.datum.open),
			" H ",
			i(e.datum.high),
			" L ",
			i(e.datum.low),
			" C ",
			i(e.datum.close)
		] }),
		draw: (t, i, a) => {
			for (let o of e) {
				let e = h(o.close >= o.open ? n : r), s = i(o.label), c = i.bandwidth * .32, l = a(Math.max(o.open, o.close)), u = a(Math.min(o.open, o.close));
				t.line(s, a(o.high), s, a(o.low), e, {
					id: o.label,
					alpha: .75
				}), u - l < 1.5 / t.H ? t.line(s - c, l, s + c, l, e, {
					id: o.label,
					white: .35,
					alpha: 1
				}) : (t.rect(s - c, l, s + c, u, e, {
					id: o.label,
					mode: "solid"
				}), t.line(s - c, l, s + c, l, e, {
					id: o.label,
					white: .45,
					alpha: 1
				})), t.hitRect(o.label, o, s - c, a(o.high), s + c, a(o.low));
			}
		}
	});
}
function Sn({ data: e, height: t = 260, color: n = "teal", medianColor: r = "yellow", bandLabel: i = "Range", medianLabel: a = "Median", format: o = q, legend: s = !0, tooltip: c, "aria-label": l }) {
	let [p, m] = J(e.flatMap((e) => [e.low, e.high]), .08);
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .18
		},
		y: {
			min: p,
			max: m,
			format: o
		},
		sweep: "x",
		legend: s ? [{
			id: "band",
			label: i,
			color: n
		}, {
			id: "median",
			label: a,
			color: r
		}] : void 0,
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			o(e.datum.median),
			" (",
			o(e.datum.low),
			"–",
			o(e.datum.high),
			")"
		] }),
		draw: (t, i, a) => {
			let o = h(n), s = h(r), c = e.map((e) => [i(e.label), a(e.high)]), l = e.map((e) => [i(e.label), a(e.low)]);
			t.area(c, l, o, {
				mode: "texture",
				density: .3,
				id: "band"
			}), t.polyline(c, o, {
				alpha: .45,
				id: "band"
			}), t.polyline(l, o, {
				alpha: .45,
				id: "band"
			}), t.polyline(e.map((e) => [i(e.label), a(e.median)]), s, {
				alpha: .95,
				id: "median"
			});
			for (let n of e) {
				let e = i(n.label), r = a(n.median);
				t.dot(e, r, s, {
					id: "median",
					size: 2,
					white: .25
				});
				let o = i.start(n.label);
				t.hit("band", n, {
					kind: "column",
					x0: t.px(o),
					x1: t.px(o + i.bandwidth)
				}, {
					x: t.px(e),
					y: t.py(r)
				});
			}
		}
	});
}
// src/lib/charts/scatter.tsx
function Cn({ series: e, xLabel: t, yLabel: n, xDomain: r, yDomain: i, height: a = 260, size: s = 2, formatX: c = q, formatY: l = q, tooltip: p, "aria-label": m }) {
	let g = o(() => e.flatMap((e) => e.points), [e]), _ = o(() => kn(g.map((e) => e.x), r), [g, r]), v = o(() => kn(g.map((e) => e.y), i), [g, i]);
	return /* @__PURE__ */ d(Y, {
		height: a,
		x: {
			min: _[0],
			max: _[1],
			format: c,
			label: t
		},
		y: {
			min: v[0],
			max: v[1],
			format: l,
			label: n
		},
		sweep: "x",
		"aria-label": m ?? "Scatter plot",
		legend: e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})),
		tooltip: (e) => p ? p(e.datum.point, e.datum.series) : /* @__PURE__ */ f(u, { children: [
			e.datum.point.label ? `${e.datum.point.label} · ` : "",
			c(e.datum.point.x),
			" · ",
			l(e.datum.point.y)
		] }),
		draw: (t, n, r) => {
			for (let i of e) {
				let e = h(i.color);
				for (let a of i.points) {
					let o = n(a.x), c = r(a.y);
					t.dot(o, c, e, {
						size: s,
						id: i.id
					}), t.hitPoint(i.id, {
						point: a,
						series: i
					}, o, c, 11);
				}
			}
		}
	});
}
function wn({ data: e, color: t = "blue", lineColor: n = "orange", xLabel: r, yLabel: i, height: a = 260, formatX: s = q, formatY: c = q, tooltip: l, "aria-label": p }) {
	let m = o(() => An(e), [e]), g = o(() => kn(e.map((e) => e.x), void 0), [e]), _ = o(() => {
		let t = [m.intercept + m.slope * g[0], m.intercept + m.slope * g[1]];
		return kn([...e.map((e) => e.y), ...t], void 0);
	}, [
		e,
		m,
		g
	]), v = h(t), y = h(n);
	return /* @__PURE__ */ d(Y, {
		height: a,
		x: {
			min: g[0],
			max: g[1],
			format: s,
			label: r
		},
		y: {
			min: _[0],
			max: _[1],
			format: c,
			label: i
		},
		sweep: "x",
		"aria-label": p ?? "Scatter plot with a linear regression",
		tooltip: (e) => l ? l(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label ? `${e.datum.label} · ` : "",
			s(e.datum.x),
			" · ",
			c(e.datum.y)
		] }),
		draw: (t, n, r) => {
			t.line(n(g[0]), r(m.intercept + m.slope * g[0]), n(g[1]), r(m.intercept + m.slope * g[1]), y, {
				id: "fit",
				alpha: .95,
				white: .3
			});
			for (let i of e) {
				let e = n(i.x), a = r(i.y);
				t.dot(e, a, v, {
					size: 2,
					id: "obs"
				}), t.hitPoint("obs", i, e, a, 11);
			}
		}
	});
}
function Tn({ points: e, color: t = "teal", height: n = 260, xLabel: r, yLabel: i, startLabel: a, endLabel: s, formatX: c = q, formatY: l = q, tooltip: p, "aria-label": m }) {
	let g = o(() => kn(e.map((e) => e.x), void 0), [e]), _ = o(() => kn(e.map((e) => e.y), void 0), [e]), v = o(() => e.map((e) => ({
		fx: (e.x - g[0]) / (g[1] - g[0] || 1),
		fy: 1 - (e.y - _[0]) / (_[1] - _[0] || 1)
	})), [
		e,
		g,
		_
	]), y = v[0], b = v[v.length - 1], x = h(t);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: g[0],
			max: g[1],
			format: c,
			label: r
		},
		y: {
			min: _[0],
			max: _[1],
			format: l,
			label: i
		},
		sweep: "x",
		"aria-label": m ?? "Connected scatter plot",
		overlay: /* @__PURE__ */ f(u, { children: [y && /* @__PURE__ */ d("span", {
			style: {
				...On,
				left: `${y.fx * 100}%`,
				top: `${y.fy * 100}%`,
				transform: "translate(-50%, -140%)"
			},
			children: a ?? e[0]?.label
		}), b && /* @__PURE__ */ d("span", {
			style: {
				...On,
				left: `${b.fx * 100}%`,
				top: `${b.fy * 100}%`,
				transform: "translate(-50%, 45%)"
			},
			children: s ?? e[e.length - 1]?.label
		})] }),
		tooltip: (e) => p ? p(e.datum.point, e.datum.index) : /* @__PURE__ */ f(u, { children: [
			e.datum.point.label,
			" · ",
			c(e.datum.point.x),
			" · ",
			l(e.datum.point.y)
		] }),
		draw: (t, n, r) => {
			let i = e.map((e) => [n(e.x), r(e.y)]);
			t.polyline(i, x, {
				alpha: .55,
				id: "path"
			}), e.forEach((i, a) => {
				let o = n(i.x), s = r(i.y), c = a === 0 ? h("green") : a === e.length - 1 ? h("orange") : void 0;
				t.dot(o, s, x, {
					size: 2,
					id: "path",
					ring: c
				}), t.hitPoint("path", {
					point: i,
					index: a
				}, o, s, 12);
			});
		}
	});
}
function En({ points: e, color: t = "violet", height: n = 260, xLabel: r, yLabel: i, identity: a = !0, format: s = q, tooltip: c, "aria-label": l }) {
	let [p, m] = o(() => kn(e.flatMap((e) => [e.previous, e.current]), void 0), [e]), g = h(t);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: p,
			max: m,
			format: s,
			label: r
		},
		y: {
			min: p,
			max: m,
			format: s,
			label: i
		},
		sweep: "x",
		"aria-label": l ?? "Lag plot with arrows",
		tooltip: (e) => c ? c(e.datum.point, e.datum.index) : /* @__PURE__ */ f(u, { children: [
			e.datum.point.label ? `${e.datum.point.label} · ` : "",
			s(e.datum.point.previous),
			" → ",
			s(e.datum.point.current)
		] }),
		draw: (t, n, r) => {
			a && t.line(n(p), r(p), n(m), r(m), h("slate"), {
				alpha: .5,
				dash: 3,
				id: "rule"
			});
			for (let i = 1; i < e.length; i++) {
				let a = e[i - 1], o = e[i], s = n(a.previous), c = r(a.current), l = n(o.previous), u = r(o.current);
				t.line(s, c, l, u, g, {
					alpha: .55,
					dash: 2,
					id: "lag"
				}), jn(t, s, c, l, u, g, "lag");
			}
			e.forEach((e, i) => {
				let a = n(e.previous), o = r(e.current);
				t.dot(a, o, g, {
					size: 2,
					id: "lag"
				}), t.hitPoint("lag", {
					point: e,
					index: i
				}, a, o, 12);
			});
		}
	});
}
function Dn({ points: e, color: t = "blue", focusColor: n = "yellow", radius: r = 22, height: i = 260, xLabel: a, yLabel: s, formatX: c = q, formatY: l = q, tooltip: p, "aria-label": m }) {
	let g = o(() => kn(e.map((e) => e.x), void 0), [e]), _ = o(() => kn(e.map((e) => e.y), void 0), [e]), v = h(t), y = h(n);
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: {
			min: g[0],
			max: g[1],
			format: c,
			label: a
		},
		y: {
			min: _[0],
			max: _[1],
			format: l,
			label: s
		},
		sweep: "x",
		"aria-label": m ?? "Dense scatter plot with nearest-point focus",
		tooltip: (e) => p ? p(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.label ? `${e.datum.label} · ` : "",
			c(e.datum.x),
			" · ",
			l(e.datum.y)
		] }),
		draw: (t, n, i) => {
			for (let a of e) {
				let e = n(a.x), o = i(a.y);
				t.dot(e, o, v, {
					size: 1,
					alpha: .8,
					id: "near"
				}), t.hitPoint("near", a, e, o, r);
			}
			let a = t.hover;
			a?.id === "near" && a.shape.kind === "point" && t.dot(a.shape.x / t.W, a.shape.y / t.H, v, {
				size: 2,
				ring: y,
				id: "near"
			});
		}
	});
}
var On = {
	position: "absolute",
	color: "var(--dl-text-2)",
	fontFamily: "var(--dl-font)",
	fontSize: 10,
	fontWeight: 600,
	letterSpacing: "0.04em",
	textTransform: "uppercase",
	whiteSpace: "nowrap",
	pointerEvents: "none"
};
function kn(e, t) {
	return t ? [t[0], t[1]] : J(e, .07);
}
function An(e) {
	let t = e.length;
	if (t < 2) return {
		slope: 0,
		intercept: e[0]?.y ?? 0,
		r2: 0
	};
	let n = 0, r = 0, i = 0, a = 0, o = 0;
	for (let t of e) n += t.x, r += t.y, i += t.x * t.x, a += t.x * t.y, o += t.y * t.y;
	let s = t * i - n * n, c = s === 0 ? 0 : (t * a - n * r) / s, l = (r - c * n) / t, u = r / t, d = 0, f = 0;
	for (let t of e) {
		let e = t.y - (l + c * t.x);
		d += e * e, f += (t.y - u) ** 2;
	}
	return {
		slope: c,
		intercept: l,
		r2: f === 0 ? 1 : Math.max(0, 1 - d / f)
	};
}
function jn(e, t, n, r, i, a, o) {
	let s = t * e.W, c = n * e.H, l = r * e.W, u = i * e.H, d = l - s, f = u - c, p = Math.hypot(d, f);
	if (p < e.pitch * 2) return;
	let m = d / p, h = f / p, g = l - m * e.pitch * 1.4, _ = u - h * e.pitch * 1.4, v = e.pitch * 2.1, y = .75, b = [
		[g, _],
		[g - m * v - h * v * y, _ - h * v + m * v * y],
		[g - m * v + h * v * y, _ - h * v - m * v * y]
	];
	for (let [t, n] of b) e.cell(e.col(t / e.W), e.row(n / e.H), a, .95, .25, o);
}
// src/lib/charts/distributions.tsx
function Mn({ groups: e, color: t = "blue", height: n = 260, xLabel: r, format: i = q, tooltip: a, "aria-label": s }) {
	let [c, l] = o(() => J(e.flatMap((e) => e.values), .05), [e]), p = o(() => e.map((e) => ({
		group: e,
		points: Rn(e.values, c, l)
	})), [
		e,
		c,
		l
	]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: c,
			max: l,
			format: i,
			label: r
		},
		y: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .15
		},
		sweep: "x",
		"aria-label": s ?? "Beeswarm plot",
		legend: e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color ?? t
		})),
		tooltip: (e) => a ? a(e.datum.group, e.datum.value) : /* @__PURE__ */ f(u, { children: [
			e.datum.group.label,
			" · ",
			i(e.datum.value)
		] }),
		draw: (e, n, r) => {
			for (let { group: i, points: a } of p) {
				let o = h(i.color ?? t);
				for (let t of a) {
					let a = n(t.value), s = r(i.label) + t.offset;
					e.dot(a, s, o, {
						size: 1,
						id: i.id
					}), e.hitPoint(i.id, {
						group: i,
						value: t.value
					}, a, s, 8);
				}
			}
		}
	});
}
function Nn({ values: e, bins: t = 12, thresholds: n, color: r = "blue", height: i = 260, xLabel: a, yLabel: s, format: c = q, tooltip: l, "aria-label": p }) {
	let m = o(() => {
		let r = n && n.length > 1 ? [...n] : zn(e, t), i = [];
		for (let t = 0; t < r.length - 1; t++) {
			let n = r[t], a = r[t + 1], o = t === r.length - 2, s = e.filter((e) => e >= n && (o ? e <= a : e < a)).length;
			i.push({
				x0: n,
				x1: a,
				count: s
			});
		}
		return i;
	}, [
		e,
		t,
		n
	]), g = Math.max(1, ...m.map((e) => e.count)), _ = Math.max(1, e.length), v = h(r);
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: {
			min: m[0]?.x0 ?? 0,
			max: m[m.length - 1]?.x1 ?? 1,
			format: c,
			label: a
		},
		y: {
			min: 0,
			max: g,
			label: s
		},
		sweep: "y",
		"aria-label": p ?? "Histogram",
		tooltip: (e) => l ? l(e.datum.bin, e.datum.share) : /* @__PURE__ */ f(u, { children: [
			c(e.datum.bin.x0),
			"–",
			c(e.datum.bin.x1),
			" · ",
			e.datum.bin.count,
			" (",
			Math.round(e.datum.share * 100),
			"%)"
		] }),
		draw: (e, t, n) => {
			for (let r of m) {
				let i = t(r.x0), a = t(r.x1), o = n(r.count);
				r.count <= 0 || (e.rect(i, o, a, 1, v, {
					mode: "texture",
					density: .42,
					id: "bins"
				}), e.line(i, o, a, o, v, {
					white: .5,
					alpha: 1,
					id: "bins"
				}), e.hitRect("bins", {
					bin: r,
					share: r.count / _
				}, i, o, a, 1));
			}
		}
	});
}
function Pn({ groups: e, color: t = "blue", height: n = 260, yLabel: r, format: i = q, tooltip: a, outlierTooltip: s, "aria-label": c }) {
	let l = o(() => e.map((e) => Bn(e.values)), [e]), [p, m] = o(() => J(e.flatMap((e) => e.values), .08), [e]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			type: "band",
			domain: e.map((e) => e.label)
		},
		y: {
			min: p,
			max: m,
			format: i,
			label: r
		},
		sweep: "y",
		"aria-label": c ?? "Box plots",
		legend: e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color ?? t
		})),
		tooltip: (e) => {
			let t = e.datum;
			return t.kind === "outlier" ? s ? s(t.group, t.value) : /* @__PURE__ */ f(u, { children: [
				t.group.label,
				" · outlier · ",
				i(t.value)
			] }) : a ? a(t.group, t.summary) : /* @__PURE__ */ f(u, { children: [
				t.group.label,
				" · median ",
				i(t.summary.median),
				" · IQR ",
				i(t.summary.q1),
				"–",
				i(t.summary.q3),
				" · ",
				t.summary.n,
				" runs"
			] });
		},
		draw: (n, r, i) => {
			e.forEach((e, a) => {
				let o = l[a], s = h(e.color ?? t), c = r(e.label), u = r.bandwidth * .28, d = u * .7;
				n.line(c, i(o.low), c, i(o.q1), s, {
					alpha: .85,
					id: e.id
				}), n.line(c, i(o.q3), c, i(o.high), s, {
					alpha: .85,
					id: e.id
				}), n.line(c - d, i(o.low), c + d, i(o.low), s, { id: e.id }), n.line(c - d, i(o.high), c + d, i(o.high), s, { id: e.id }), n.rect(c - u, i(o.q3), c + u, i(o.q1), s, {
					mode: "texture",
					density: .45,
					id: e.id
				}), n.rect(c - u, i(o.q3), c + u, i(o.q1), s, {
					mode: "outline",
					id: e.id
				}), n.line(c - u, i(o.median), c + u, i(o.median), s, {
					alpha: 1,
					white: .55,
					id: e.id
				});
				for (let t of o.outliers) n.dot(c, i(t), s, {
					size: 1,
					id: e.id
				}), n.hitPoint(e.id, {
					kind: "outlier",
					group: e,
					value: t
				}, c, i(t), 8);
				n.hitRect(e.id, {
					kind: "summary",
					group: e,
					summary: o
				}, c - u, i(o.high), c + u, i(o.low));
			});
		}
	});
}
function Fn({ groups: e, color: t = "blue", height: n = 260, xLabel: r, format: i = q, tooltip: a, "aria-label": s }) {
	let [c, l] = o(() => J(e.flatMap((e) => e.values), .04), [e]), p = o(() => e.map((e) => {
		let t = [...e.values].sort((e, t) => e - t);
		return {
			group: e,
			points: t.map((e, n) => ({
				value: e,
				share: (n + 1) / Math.max(1, t.length)
			}))
		};
	}), [e]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: c,
			max: l,
			format: i,
			label: r
		},
		y: {
			min: 0,
			max: 1,
			format: (e) => `${Math.round(e * 100)}%`
		},
		sweep: "x",
		"aria-label": s ?? "Empirical cumulative distribution",
		legend: e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color ?? t
		})),
		tooltip: (e) => a ? a(e.datum.group, e.datum.value, e.datum.share) : /* @__PURE__ */ f(u, { children: [
			e.datum.group.label,
			" · ≤ ",
			i(e.datum.value),
			" · ",
			Math.round(e.datum.share * 100),
			"%"
		] }),
		draw: (e, n, r) => {
			for (let { group: i, points: a } of p) {
				let o = h(i.color ?? t), s = a[0];
				if (!s) continue;
				let c = [[n(s.value), r(0)], ...a.map((e) => [n(e.value), r(e.share)])];
				e.polyline(c, o, {
					step: !0,
					alpha: .9,
					id: i.id
				});
				for (let t of a) {
					let a = n(t.value), s = r(t.share);
					e.dot(a, s, o, {
						size: 1,
						id: i.id
					}), e.hitPoint(i.id, {
						group: i,
						value: t.value,
						share: t.share
					}, a, s, 9);
				}
			}
		}
	});
}
function In({ groups: e, color: t = "blue", height: n = 280, xLabel: r, overlap: i = 1.3, format: a = q, tooltip: s, "aria-label": c }) {
	let { domain: l, rows: p, baselines: m } = o(() => {
		let t = J(e.flatMap((e) => e.values), .06), n = e.length, r = n > 1 ? .6199999999999999 / (n - 1) : 0, a = e.map((e, t) => n > 1 ? 1 - (.32 + t * r) : .55), o = n > 1 ? Math.min(r * i, .3) : .3;
		return {
			domain: t,
			rows: e.map((e) => ({
				group: e,
				curve: Hn(e.values, t),
				rise: o
			})),
			baselines: a
		};
	}, [e, i]), g = o(() => new Map(m.map((t, n) => [t, e[n]?.label ?? ""])), [m, e]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: l[0],
			max: l[1],
			format: a,
			label: r
		},
		y: {
			min: 0,
			max: 1,
			ticks: m,
			format: (e) => g.get(e) ?? ""
		},
		sweep: "y",
		margin: { left: 78 },
		"aria-label": c ?? "Ridgeline",
		legend: e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color ?? t
		})),
		tooltip: (e) => s ? s(e.datum.group, e.datum.peak) : /* @__PURE__ */ f(u, { children: [
			e.datum.group.label,
			" · peak ",
			a(e.datum.peak),
			" · ",
			e.datum.group.values.length,
			" runs"
		] }),
		draw: (e, n, r) => {
			p.forEach(({ group: i, curve: a, rise: o }, s) => {
				let c = m[s] ?? 0, l = h(i.color ?? t), u = a.map((e) => [n(e.x), r(c + e.d * o)]);
				if (u.length < 2) return;
				e.area(u, r(c), l, {
					mode: "texture",
					density: .32,
					id: i.id
				}), e.polyline(u, l, {
					alpha: .9,
					id: i.id
				}), e.line(0, r(c), 1, r(c), l, {
					alpha: .35,
					dash: 2,
					id: i.id
				});
				let d = a.reduce((e, t) => t.d > e.d ? t : e, a[0]);
				e.hitPoint(i.id, {
					group: i,
					peak: d.x
				}, n(d.x), r(c + o * .85), 14);
			});
		}
	});
}
function Ln({ groups: e, color: t = "blue", height: n = 280, xLabel: r, format: i = q, tooltip: a, "aria-label": s }) {
	let { domain: c, rows: l } = o(() => {
		let t = J(e.flatMap((e) => e.values), .06);
		return {
			domain: t,
			rows: e.map((e) => ({
				group: e,
				curve: Hn(e.values, t),
				summary: Bn(e.values)
			}))
		};
	}, [e]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: c[0],
			max: c[1],
			format: i,
			label: r
		},
		y: {
			type: "band",
			domain: e.map((e) => e.label),
			padding: .3
		},
		sweep: "y",
		"aria-label": s ?? "Violin plots",
		legend: e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color ?? t
		})),
		tooltip: (e) => a ? a(e.datum.group, e.datum.summary) : /* @__PURE__ */ f(u, { children: [
			e.datum.group.label,
			" · median ",
			i(e.datum.summary.median),
			" · ",
			e.datum.summary.n,
			" runs"
		] }),
		draw: (e, n, r) => {
			for (let { group: i, curve: a, summary: o } of l) {
				if (a.length < 2) continue;
				let s = h(i.color ?? t), l = r(i.label), u = r.bandwidth * .46, d = a.map((e) => [n(e.x), l - e.d * u]), f = a.map((e) => [n(e.x), l + e.d * u]), p = [...d, ...[...f].reverse()];
				e.polygon(p, s, {
					mode: "texture",
					density: .45,
					id: i.id
				}), e.polygon(p, s, {
					mode: "outline",
					id: i.id
				}), e.hitRect(i.id, {
					group: i,
					summary: o
				}, n(c[0]), l - u, n(c[1]), l + u), e.dot(n(o.median), l, s, {
					size: 2,
					white: .7,
					id: i.id
				}), e.hitPoint(i.id, {
					group: i,
					summary: o
				}, n(o.median), l, 12);
			}
		}
	});
}
function Rn(e, t, n) {
	let r = n - t || 1, i = e.map((e) => ({
		value: e,
		t: (e - t) / r,
		offset: 0
	})).sort((e, t) => e.t - t.t), a = [];
	for (let e of i) {
		let t = 0;
		for (let n = 0; n <= 5; n++) {
			let r = n === 0 ? 0 : (n % 2 == 1 ? 1 : -1) * Math.ceil(n / 2) * .02;
			if (t = r, !a.some((t) => Math.hypot((t.t - e.t) * 1.9, t.offset - r) < .03)) break;
		}
		e.offset = t, a.push({
			t: e.t,
			offset: t
		});
	}
	return i.map(({ value: e, offset: t }) => ({
		value: e,
		offset: t
	}));
}
function zn(e, t) {
	let [n, r] = J(e, 0), i = Math.max(1, Math.round(t)), a = (r - n) / i || 1;
	return Array.from({ length: i + 1 }, (e, t) => n + a * t);
}
function Bn(e) {
	let t = [...e].sort((e, t) => e - t), n = t.length;
	if (n === 0) return {
		q1: 0,
		median: 0,
		q3: 0,
		low: 0,
		high: 0,
		outliers: [],
		n: 0
	};
	let r = Vn(t, .25), i = Vn(t, .5), a = Vn(t, .75), o = a - r, s = r - o * 1.5, c = a + o * 1.5, l = t.filter((e) => e >= s && e <= c);
	return {
		q1: r,
		median: i,
		q3: a,
		low: l[0] ?? r,
		high: l[l.length - 1] ?? a,
		outliers: t.filter((e) => e < s || e > c),
		n
	};
}
function Vn(e, t) {
	if (e.length === 0) return 0;
	let n = (e.length - 1) * t, r = Math.floor(n), i = Math.ceil(n);
	return e[r] + (e[i] - e[r]) * (n - r);
}
function Hn(e, t, n = 72) {
	let r = e.length;
	if (r === 0) return [];
	let i = e.reduce((e, t) => e + t, 0) / r, a = e.reduce((e, t) => e + (t - i) ** 2, 0) / Math.max(1, r - 1), o = Math.sqrt(a) || (t[1] - t[0]) / 6 || 1, s = Math.max(1.06 * o * r ** -.2, (t[1] - t[0]) / 60), c = (t[1] - t[0]) / (n - 1), l = Array.from({ length: n }, (n, i) => {
		let a = t[0] + i * c, o = 0;
		for (let t of e) {
			let e = (a - t) / s;
			o += Math.exp(-.5 * e * e);
		}
		return {
			x: a,
			d: o / (r * s * Math.sqrt(2 * Math.PI))
		};
	}), u = Math.max(...l.map((e) => e.d), 1e-12);
	return l.map((e) => ({
		x: e.x,
		d: e.d / u
	}));
}
// src/lib/charts/heatmaps.tsx
var Un = 864e5, Wn = [
	"Mon",
	"Tue",
	"Wed",
	"Thu",
	"Fri",
	"Sat",
	"Sun"
], Gn = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec"
], Kn = (e) => Array.from(new Set(e));
function qn(e, t, n = .14) {
	let r = t < 0 ? 0 : t > 1 ? 1 : t;
	return {
		c: h(e),
		alpha: n + (1 - n) * r,
		white: .03 + .32 * r
	};
}
function Jn(e) {
	return new Date(e).toISOString().slice(0, 10);
}
function Yn(e) {
	return Date.parse(`${e}T00:00:00Z`);
}
function Xn({ data: e, columns: t, rows: n, color: r = "blue", height: i = 260, min: a, max: s, format: c = q, tooltip: l, "aria-label": p }) {
	let m = o(() => t ?? Kn(e.map((e) => e.x)), [t, e]), h = o(() => n ?? Kn(e.map((e) => e.y)), [n, e]), { byCell: g, lo: _, hi: v } = o(() => {
		let t = e.map((e) => e.value);
		return {
			byCell: new Map(e.map((e) => [`${e.y}\u0001${e.x}`, e])),
			lo: a ?? (t.length ? Math.min(...t) : 0),
			hi: s ?? (t.length ? Math.max(...t) : 1)
		};
	}, [
		e,
		a,
		s
	]), y = v - _ || 1;
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: {
			type: "band",
			domain: m,
			padding: .04
		},
		y: {
			type: "band",
			domain: h,
			padding: .04
		},
		"aria-label": p,
		tooltip: (e) => l ? l(e.datum) : /* @__PURE__ */ f(u, { children: [
			e.datum.y,
			" · ",
			e.datum.x,
			" · ",
			c(e.datum.value)
		] }),
		draw: (e, t, n) => {
			for (let i of h) {
				let a = n.start(i), o = a + n.bandwidth;
				for (let n of m) {
					let s = t.start(n), c = s + t.bandwidth, l = g.get(`${i}\u0001${n}`), { c: u, alpha: d, white: f } = qn(r, l ? (l.value - _) / y : 0);
					e.rect(s, a, c, o, u, {
						id: "matrix",
						mode: "solid",
						alpha: d,
						white: f
					}), l && (e.hitRect("matrix", l, s, a, c, o), e.hover?.datum === l && e.rect(s, a, c, o, u, {
						mode: "outline",
						alpha: 1,
						white: .45
					}));
				}
			}
		}
	});
}
function Zn({ data: e, color: t = "green", height: n = 210, format: r = q, tooltip: i, "aria-label": a }) {
	let s = o(() => {
		if (!e.length) return null;
		let t = Infinity, n = -Infinity, r = /* @__PURE__ */ new Map();
		for (let i of e) {
			let e = Yn(i.date);
			Number.isFinite(e) && (r.set(e, i.value), e < t && (t = e), e > n && (n = e));
		}
		if (!Number.isFinite(t)) return null;
		let i = (e) => e - (new Date(e).getUTCDay() + 6) % 7 * Un, a = i(t), o = i(n), s = [], c = [], l = 0;
		for (let e = a, t = 0; e <= o; e += 7 * Un, t++) {
			let n = [], i = "";
			for (let t = 0; t < 7; t++) {
				let a = e + t * Un, o = r.get(a) ?? 0;
				o > l && (l = o), new Date(a).getUTCDate() === 1 && (i = Gn[new Date(a).getUTCMonth()]), n.push({
					date: Jn(a),
					value: o
				});
			}
			!i && t === 0 && (i = Gn[new Date(e).getUTCMonth()]), s.push(n), c.push(i);
		}
		return {
			weeks: s,
			monthLabels: c,
			max: l || 1
		};
	}, [e]), c = o(() => s ? s.weeks.map((e, t) => `w${t}`) : [], [s]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		margin: {
			left: 40,
			top: 6
		},
		x: {
			type: "band",
			domain: c,
			padding: .16,
			format: (e) => s?.monthLabels[Number(e.slice(1))] ?? ""
		},
		y: {
			type: "band",
			domain: Wn,
			padding: .16
		},
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum) : /* @__PURE__ */ f(u, { children: [
			new Date(Yn(e.datum.date)).toLocaleDateString("en-GB", {
				weekday: "short",
				day: "numeric",
				month: "short",
				timeZone: "UTC"
			}),
			" ·",
			" ",
			r(e.datum.value)
		] }),
		draw: (e, n, r) => {
			s && s.weeks.forEach((i, a) => {
				let o = n.start(`w${a}`), c = o + n.bandwidth;
				i.forEach((n, i) => {
					let a = r.start(Wn[i]), l = a + r.bandwidth;
					if (n.value <= 0) e.rect(o, a, c, l, h("slate"), {
						id: "days",
						mode: "solid",
						alpha: .07,
						white: 0
					});
					else {
						let { c: r, alpha: i, white: u } = qn(t, n.value / s.max, .16);
						e.rect(o, a, c, l, r, {
							id: "days",
							mode: "solid",
							alpha: i,
							white: u
						});
					}
					e.hitRect("days", n, o, a, c, l), e.hover?.datum === n && e.rect(o, a, c, l, h(t), {
						mode: "outline",
						alpha: 1,
						white: .55
					});
				});
			});
		}
	});
}
function Qn({ data: e, bins: t = 26, color: n = "violet", height: r = 260, xLabel: i, yLabel: a, format: s = q, tooltip: c, "aria-label": l }) {
	let p = o(() => {
		let [n, r] = J(e.map((e) => e.x), .01), [i, a] = J(e.map((e) => e.y), .01), o = Math.max(4, Math.round(t)), s = Math.max(3, Math.round(t * .55)), c = /* @__PURE__ */ new Map();
		for (let t of e) {
			let e = Math.min(o - 1, Math.max(0, Math.floor((t.x - n) / (r - n) * o))), l = Math.min(s - 1, Math.max(0, Math.floor((a - t.y) / (a - i) * s))), u = `${e},${l}`, d = c.get(u);
			d ? d.count += 1 : c.set(u, {
				x0: n + e / o * (r - n),
				x1: n + (e + 1) / o * (r - n),
				y0: i + (s - 1 - l) / s * (a - i),
				y1: i + (s - l) / s * (a - i),
				count: 1
			});
		}
		let l = [...c.values()];
		return {
			xLo: n,
			xHi: r,
			yLo: i,
			yHi: a,
			cells: l,
			max: Math.max(1, ...l.map((e) => e.count))
		};
	}, [e, t]);
	return /* @__PURE__ */ d(Y, {
		height: r,
		x: {
			min: p.xLo,
			max: p.xHi,
			label: i,
			format: s
		},
		y: {
			min: p.yLo,
			max: p.yHi,
			label: a,
			format: s
		},
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			s(e.datum.x0),
			"–",
			s(e.datum.x1),
			" × ",
			s(e.datum.y0),
			"–",
			s(e.datum.y1),
			" · ",
			e.datum.count,
			" points"
		] }),
		draw: (e, t, r) => {
			for (let i of p.cells) {
				let a = t(i.x0), o = t(i.x1), s = r(i.y1), c = r(i.y0), { c: l, alpha: u, white: d } = qn(n, i.count / p.max, .12);
				e.rect(a, s, o, c, l, {
					id: "bins",
					mode: "solid",
					alpha: u,
					white: d
				}), e.hitRect("bins", i, a, s, o, c), e.hover?.datum === i && e.rect(a, s, o, c, l, {
					mode: "outline",
					alpha: 1,
					white: .45
				});
			}
		}
	});
}
var $n = (e, t) => {
	let n = 0;
	for (let r of t) e >= r && n++;
	return n;
};
function er({ values: e, levels: t, color: n = "teal", height: r = 270, format: i = q, xLabel: a, yLabel: s, tooltip: c, "aria-label": l }) {
	let p = o(() => {
		let n = e.length, r = n > 0 ? e[0]?.length ?? 0 : 0;
		if (!n || !r) return null;
		let i = Infinity, a = -Infinity;
		for (let t of e) for (let e of t) e < i && (i = e), e > a && (a = e);
		let o = t && t.length ? t : Array.from({ length: 4 }, (e, t) => i + (a - i) * (t + 1) / 5);
		return {
			rows: n,
			cols: r,
			thresholds: o,
			bands: o.length + 1,
			grid: e.map((e) => e.map((e) => $n(e, o)))
		};
	}, [e, t]);
	return /* @__PURE__ */ d(Y, {
		height: r,
		x: {
			min: 0,
			max: 1,
			hideTicks: !0,
			label: a
		},
		y: {
			min: 0,
			max: 1,
			hideTicks: !0,
			label: s
		},
		field: .02,
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			i(e.datum.value),
			" · band ",
			e.datum.band + 1,
			" of ",
			p?.bands ?? 1
		] }),
		draw: (t) => {
			if (!p) return;
			let { rows: r, cols: i, grid: a, bands: o } = p, s = 1 / i, c = 1 / r, l = (e, t) => e < 0 || t < 0 || e >= r || t >= i ? void 0 : a[e]?.[t];
			for (let u = 0; u < r; u++) for (let r = 0; r < i; r++) {
				let i = a[u][r], d = {
					row: u,
					col: r,
					value: e[u][r],
					band: i
				}, f = r * s, p = u * c, m = f + s, g = p + c, _ = o > 1 ? i / (o - 1) : 1;
				t.rect(f, p, m, g, h(n), {
					id: "field",
					mode: "solid",
					alpha: .15 + .85 * _,
					white: .02 + .26 * _
				}), (l(u - 1, r) !== i || l(u + 1, r) !== i || l(u, r - 1) !== i || l(u, r + 1) !== i) && t.rect(f, p, m, g, h(n), {
					id: "field",
					mode: "outline",
					alpha: .9,
					white: .6
				}), t.hitRect("field", d, f, p, m, g);
			}
		}
	});
}
var Q = 42, tr = 24;
function nr({ data: e, bandwidth: t = .09, levels: n = 5, color: r = "pink", height: i = 270, xLabel: a, yLabel: s, format: c = (e) => e.toFixed(2), tooltip: l, "aria-label": p }) {
	let m = o(() => {
		if (!e.length) return null;
		let [r, i] = J(e.map((e) => e.x), .05), [a, o] = J(e.map((e) => e.y), .05), s = Math.max(.02, t), c = (i - r) * s, l = (o - a) * s, u = /* @__PURE__ */ new Float64Array(1008), d = 0;
		for (let t = 0; t < tr; t++) {
			let n = o - (t + .5) / tr * (o - a);
			for (let a = 0; a < Q; a++) {
				let o = r + (a + .5) / Q * (i - r), s = 0;
				for (let t of e) {
					let e = (t.x - o) / c, r = (t.y - n) / l;
					s += Math.exp(-.5 * (e * e + r * r));
				}
				u[t * Q + a] = s, s > d && (d = s);
			}
		}
		let f = Math.max(2, Math.round(n)), p = Array.from({ length: f - 1 }, (e, t) => d * ((t + 1) / f) * .95), m = /* @__PURE__ */ new Uint8Array(1008);
		for (let e = 0; e < u.length; e++) m[e] = $n(u[e], p);
		let h = [];
		for (let e = 0; e < tr; e++) for (let t = 0; t < Q; t++) {
			let n = m[e * Q + t];
			n !== 0 && h.push({
				x: r + (t + .5) / Q * (i - r),
				y: o - (e + .5) / tr * (o - a),
				density: u[e * Q + t],
				level: n,
				row: e,
				col: t
			});
		}
		return {
			xLo: r,
			xHi: i,
			yLo: a,
			yHi: o,
			cells: h,
			bands: m,
			levels: f
		};
	}, [
		e,
		t,
		n
	]), g = 1 / Q, _ = 1 / tr;
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: {
			min: 0,
			max: 1,
			hideTicks: !0,
			label: a
		},
		y: {
			min: 0,
			max: 1,
			hideTicks: !0,
			label: s
		},
		field: .02,
		grid: !1,
		"aria-label": p,
		tooltip: (e) => l ? l(e.datum) : /* @__PURE__ */ f(u, { children: [
			"density ≈ ",
			c(e.datum.density),
			" · band ",
			e.datum.level,
			" of ",
			m?.levels ?? 1
		] }),
		draw: (e) => {
			if (!m) return;
			let { bands: t, levels: n } = m, i = (e, n) => e < 0 || n < 0 || e >= tr || n >= Q ? 0 : t[e * Q + n];
			for (let t of m.cells) {
				let { row: a, col: o } = t, s = o * g, c = a * _, l = s + g, u = c + _, d = n > 1 ? t.level / (n - 1) : 1;
				e.rect(s, c, l, u, h(r), {
					id: "density",
					mode: "solid",
					alpha: .18 + .82 * d,
					white: .02 + .3 * d
				}), (i(a - 1, o) < t.level || i(a + 1, o) < t.level || i(a, o - 1) < t.level || i(a, o + 1) < t.level) && e.rect(s, c, l, u, h(r), {
					id: "density",
					mode: "outline",
					alpha: .9,
					white: .6
				}), e.hitRect("density", t, s, c, l, u);
			}
		}
	});
}
var rr = 1.6;
function ir({ data: e, bins: t = 22, color: n = "orange", height: r = 280, xLabel: i, yLabel: a, tooltip: s, "aria-label": c }) {
	let l = o(() => {
		if (!e.length) return null;
		let [n, r] = J(e.map((e) => e.x), .02), [i, a] = J(e.map((e) => e.y), .02), o = rr / (1.5 * Math.max(6, Math.round(t))), s = Math.sqrt(3) * o, c = /* @__PURE__ */ new Map();
		for (let t of e) {
			let e = (t.x - n) / (r - n) * rr, l = (a - t.y) / (a - i), u = Math.round(e / (1.5 * o)), d = 0, f = 0, p = Infinity;
			for (let t = -2; t <= 2; t++) {
				let n = u + t, r = Math.round(l / s - .5 * (n & 1));
				for (let t = -2; t <= 2; t++) {
					let i = r + t, a = 1.5 * o * n, c = s * (i + .5 * (n & 1)), u = (e - a) ** 2 + (l - c) ** 2;
					u < p && (p = u, d = n, f = i);
				}
			}
			let m = `${d},${f}`, h = c.get(m);
			h ? h.count += 1 : c.set(m, {
				q: d,
				row: f,
				count: 1
			});
		}
		let l = [], u = 1;
		for (let { q: e, row: t, count: d } of c.values()) {
			let c = 1.5 * o * e / rr, f = s * (t + .5 * (e & 1));
			c < 0 || c > 1 || f < 0 || f > 1 || (d > u && (u = d), l.push({
				x: n + c * (r - n),
				y: a - f * (a - i),
				count: d
			}));
		}
		return {
			xLo: n,
			xHi: r,
			yLo: i,
			yHi: a,
			r: o,
			cells: l,
			max: u
		};
	}, [e, t]);
	return /* @__PURE__ */ d(Y, {
		height: r,
		x: {
			min: 0,
			max: 1,
			hideTicks: !0,
			label: i
		},
		y: {
			min: 0,
			max: 1,
			hideTicks: !0,
			label: a
		},
		field: .02,
		grid: !1,
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [e.datum.count, " points in this bin"] }),
		draw: (e) => {
			if (!l) return;
			let { r: t } = l, r = t * e.H, i = r / e.W, a = r / e.H, o = .9;
			for (let t of l.cells) {
				let s = (t.x - l.xLo) / (l.xHi - l.xLo), c = (l.yHi - t.y) / (l.yHi - l.yLo), u = [];
				for (let e = 0; e < 6; e++) {
					let t = e * Math.PI / 3;
					u.push([s + i * o * Math.cos(t), c + a * o * Math.sin(t)]);
				}
				let { c: d, alpha: f, white: p } = qn(n, t.count / l.max, .14);
				e.polygon(u, d, {
					id: "hex",
					mode: "solid",
					alpha: f,
					white: p
				}), e.hitPoint("hex", t, s, c, Math.max(6, r * .75));
			}
		}
	});
}
// src/lib/charts/maps.tsx
var ar = [
	{
		id: "north-america",
		label: "North America",
		points: [
			[-168, 65],
			[-160, 71],
			[-140, 70],
			[-120, 70],
			[-100, 74],
			[-80, 73],
			[-62, 66],
			[-55, 52],
			[-66, 45],
			[-70, 41],
			[-75, 35],
			[-80, 26],
			[-84, 29],
			[-90, 29],
			[-97, 26],
			[-105, 20],
			[-110, 23],
			[-114, 29],
			[-124, 40],
			[-124, 48],
			[-135, 57],
			[-150, 59],
			[-165, 55]
		]
	},
	{
		id: "south-america",
		label: "South America",
		points: [
			[-81, 8],
			[-76, 11],
			[-62, 11],
			[-52, 5],
			[-35, -4],
			[-38, -13],
			[-48, -25],
			[-58, -35],
			[-62, -40],
			[-66, -45],
			[-70, -53],
			[-75, -48],
			[-72, -38],
			[-70, -20],
			[-75, -5],
			[-80, 0]
		]
	},
	{
		id: "europe",
		label: "Europe",
		points: [
			[-10, 36],
			[-9, 43],
			[-2, 44],
			[0, 49],
			[2, 51],
			[4, 53],
			[8, 54],
			[10, 58],
			[12, 55],
			[18, 56],
			[22, 60],
			[25, 65],
			[30, 70],
			[40, 68],
			[45, 60],
			[48, 52],
			[40, 47],
			[35, 45],
			[30, 41],
			[24, 40],
			[20, 38],
			[15, 38],
			[12, 44],
			[3, 42],
			[-4, 37]
		]
	},
	{
		id: "africa",
		label: "Africa",
		points: [
			[-17, 15],
			[-16, 22],
			[-10, 27],
			[0, 32],
			[10, 33],
			[20, 32],
			[32, 31],
			[35, 24],
			[43, 11],
			[51, 11],
			[42, -2],
			[40, -10],
			[35, -20],
			[33, -26],
			[27, -34],
			[20, -35],
			[15, -28],
			[12, -18],
			[9, -2],
			[2, 5],
			[-8, 5],
			[-13, 9]
		]
	},
	{
		id: "asia",
		label: "Asia",
		points: [
			[30, 70],
			[45, 75],
			[60, 72],
			[75, 73],
			[90, 76],
			[105, 77],
			[120, 73],
			[140, 72],
			[160, 69],
			[180, 66],
			[180, 60],
			[160, 60],
			[150, 50],
			[140, 45],
			[130, 43],
			[126, 37],
			[122, 31],
			[118, 24],
			[110, 20],
			[105, 10],
			[100, 5],
			[98, 10],
			[93, 20],
			[88, 21],
			[80, 16],
			[77, 8],
			[72, 20],
			[66, 24],
			[58, 25],
			[50, 30],
			[45, 38],
			[38, 42],
			[33, 45],
			[30, 50],
			[35, 58],
			[30, 62]
		]
	},
	{
		id: "australia",
		label: "Australia",
		points: [
			[113, -22],
			[114, -27],
			[118, -35],
			[129, -32],
			[138, -35],
			[146, -39],
			[150, -37],
			[153, -28],
			[146, -19],
			[140, -17],
			[132, -12],
			[125, -14],
			[118, -20]
		]
	},
	{
		id: "greenland",
		label: "Greenland",
		points: [
			[-45, 60],
			[-52, 65],
			[-58, 70],
			[-50, 76],
			[-40, 82],
			[-22, 82],
			[-18, 75],
			[-25, 68],
			[-38, 61]
		]
	},
	{
		id: "antarctica",
		label: "Antarctica",
		points: [
			[-180, -70],
			[-120, -73],
			[-60, -63],
			[0, -70],
			[60, -68],
			[120, -73],
			[180, -70],
			[180, -86],
			[-180, -86]
		]
	}
];
function or(e, t, n) {
	let r = !1;
	for (let i = 0, a = n.length - 1; i < n.length; a = i++) {
		let [o, s] = n[i], [c, l] = n[a];
		s > t != l > t && e < (c - o) * (t - s) / (l - s) + o && (r = !r);
	}
	return r;
}
var sr = (() => {
	let e = [];
	for (let t = -84; t <= 84; t += 2.5) for (let n = -180; n < 180; n += 2.5) {
		let r = ar.find((e) => or(n, t, e.points));
		r && e.push({
			lon: n,
			lat: t,
			region: r.id,
			label: r.label
		});
	}
	return e;
})(), cr = 14 * Math.PI / 180;
function lr(e, t, n, r) {
	if (e === "equirectangular") {
		let e = Math.min(n, r * 2), t = e / 2, i = (n - e) / 2, a = (r - t) / 2;
		return (o, s) => ({
			fx: (i + (o + 180) / 360 * e) / n,
			fy: (a + (90 - s) / 180 * t) / r,
			visible: !0
		});
	}
	let i = Math.min(n, r) / 2 * .94;
	return (e, a) => {
		let o = (e - t) * Math.PI / 180, s = a * Math.PI / 180, c = Math.sin(cr) * Math.sin(s) + Math.cos(cr) * Math.cos(s) * Math.cos(o), l = Math.cos(s) * Math.sin(o), u = Math.cos(cr) * Math.sin(s) - Math.sin(cr) * Math.cos(s) * Math.cos(o);
		return {
			fx: .5 + l * i / n,
			fy: .5 - u * i / r,
			visible: c > 0
		};
	};
}
var ur = (e, t) => Math.min(e, t) / 2 * .94;
function dr(e, t) {
	let n = [];
	for (let e = -180; e < 180; e += 30) {
		let r = [];
		for (let i = -90; i <= 90; i += 4) {
			let a = t(e, i);
			a.visible ? r.push([a.fx, a.fy]) : (n.push(r), r = []);
		}
		n.push(r);
	}
	for (let e of [
		-60,
		-30,
		0,
		30,
		60
	]) {
		let r = [];
		for (let i = -180; i <= 180; i += 4) {
			let a = t(i, e);
			a.visible ? r.push([a.fx, a.fy]) : (n.push(r), r = []);
		}
		n.push(r);
	}
	for (let t of n) t.length > 1 && e.polyline(t, h("slate"), {
		alpha: .14,
		dash: 3,
		id: "graticule"
	});
}
function fr(e, t, n, r, i = 1, a = !1) {
	for (let o = 0; o < sr.length; o += i) {
		let i = sr[o], s = t(i.lon, i.lat);
		s.visible && e.dot(s.fx, s.fy, n, {
			size: 1,
			alpha: r,
			white: .08,
			id: a ? i.region : void 0
		});
	}
}
function pr({ projection: e = "equirectangular", rotate: t = -20, color: n = "teal", height: r = 300, graticule: i = !0, tooltip: a, "aria-label": o }) {
	return /* @__PURE__ */ d(Y, {
		height: r,
		field: .02,
		sweep: "none",
		"aria-label": o,
		tooltip: (e) => a ? a(e.datum) : e.datum.label,
		draw: (r) => {
			let a = lr(e, t, r.W, r.H);
			e === "orthographic" && r.circle(.5, .5, ur(r.W, r.H), h("slate"), {
				mode: "outline",
				alpha: .22,
				white: .05,
				id: "globe"
			}), i && dr(r, a), fr(r, a, h(n), .85, 1, !0);
			for (let e of sr) {
				let t = a(e.lon, e.lat);
				t.visible && r.hitPoint(e.region, {
					id: e.region,
					label: e.label
				}, t.fx, t.fy, 9);
			}
		}
	});
}
function mr({ data: e, projection: t = "equirectangular", rotate: n = -20, color: r = "pink", max: i, height: a = 300, format: o = q, tooltip: s, "aria-label": c }) {
	let l = Math.max(1e-9, i ?? Math.max(...e.map((e) => e.value), 1));
	return /* @__PURE__ */ d(Y, {
		height: a,
		field: .02,
		sweep: "none",
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : `${e.datum.label} · ${o(e.datum.value)}`,
		draw: (i) => {
			let a = lr(t, n, i.W, i.H);
			t === "orthographic" && i.circle(.5, .5, ur(i.W, i.H), h("slate"), {
				mode: "outline",
				alpha: .22,
				white: .05,
				id: "globe"
			}), fr(i, a, h("slate"), .42, 2);
			let o = h(r);
			for (let t of e) {
				let e = a(t.lon, t.lat);
				if (!e.visible) continue;
				let n = 3 + 15 * Math.sqrt(Math.max(0, t.value) / l);
				i.circle(e.fx, e.fy, n, o, {
					id: t.id,
					mode: "solid",
					alpha: .62,
					white: .05
				}), i.dot(e.fx, e.fy, o, {
					id: t.id,
					size: 2,
					alpha: 1,
					white: .7
				}), i.hitPoint(t.id, t, e.fx, e.fy, Math.max(n, 11));
			}
		}
	});
}
var hr = (e, t) => {
	let n = e * Math.PI / 180, r = t * Math.PI / 180;
	return {
		x: Math.cos(r) * Math.cos(n),
		y: Math.cos(r) * Math.sin(n),
		z: Math.sin(r)
	};
};
function gr(e, t, n) {
	let r = hr(e[0], e[1]), i = hr(t[0], t[1]), a = Math.min(1, Math.max(-1, r.x * i.x + r.y * i.y + r.z * i.z)), o = Math.acos(a);
	if (o < 1e-6) return e;
	let s = Math.sin((1 - n) * o) / Math.sin(o), c = Math.sin(n * o) / Math.sin(o), l = s * r.x + c * i.x, u = s * r.y + c * i.y, d = s * r.z + c * i.z;
	return [Math.atan2(u, l) * 180 / Math.PI, Math.atan2(d, Math.hypot(l, u)) * 180 / Math.PI];
}
var _r = [
	"teal",
	"pink",
	"yellow",
	"violet",
	"blue",
	"green",
	"orange"
];
function vr({ cities: e, routes: t, projection: n = "equirectangular", rotate: r = -20, height: i = 320, speed: a = 9, tooltip: s, "aria-label": c }) {
	let l = o(() => {
		let n = new Map(e.map((e) => [e.id, e]));
		return t.flatMap((e) => {
			let t = n.get(e.from), r = n.get(e.to);
			return !t || !r ? [] : [{
				route: e,
				from: t,
				to: r,
				points: Array.from({ length: 49 }, (e, n) => gr([t.lon, t.lat], [r.lon, r.lat], n / 48))
			}];
		});
	}, [e, t]);
	return /* @__PURE__ */ d(Y, {
		height: i,
		field: .02,
		sweep: "none",
		live: !0,
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum) : e.datum.label ?? `${e.datum.from} → ${e.datum.to}`,
		draw: (e) => {
			let t = lr(n, r, e.W, e.H);
			n === "orthographic" && e.circle(.5, .5, ur(e.W, e.H), h("slate"), {
				mode: "outline",
				alpha: .22,
				white: .05,
				id: "globe"
			}), dr(e, t), fr(e, t, h("slate"), .4, 2), l.forEach(({ route: n, from: r, to: i, points: o }, s) => {
				let c = h(_r[s % _r.length]), l = `${n.from}-${n.to}`, u = [], d = () => {
					u.length > 1 && e.polyline(u, c, {
						alpha: .5,
						dash: 2,
						id: l
					}), u = [];
				};
				for (let [e, n] of o) {
					let r = t(e, n);
					r.visible ? u.push([r.fx, r.fy]) : d();
				}
				d();
				for (let n of [r, i]) {
					let r = t(n.lon, n.lat);
					r.visible && e.dot(r.fx, r.fy, c, {
						id: l,
						size: 2,
						alpha: 1,
						white: .45
					});
				}
				let f = (e.time / Math.max(2, a) + s * .17) % 1;
				for (let n = 0; n < 4; n++) {
					let a = f - n * .014;
					a < 0 && (a += 1);
					let [o, s] = gr([r.lon, r.lat], [i.lon, i.lat], a), u = t(o, s);
					u.visible && e.dot(u.fx, u.fy, c, {
						id: l,
						size: n === 0 ? 3 : 2,
						alpha: 1 - n * .2,
						white: n === 0 ? .9 : .45
					});
				}
				let [p, m] = gr([r.lon, r.lat], [i.lon, i.lat], .5), g = t(p, m);
				g.visible && e.hitPoint(l, {
					from: r.label,
					to: i.label,
					label: n.label
				}, g.fx, g.fy, 14);
			});
		}
	});
}
function yr({ data: e, color: t = "blue", height: n = 300, columns: r, format: i = q, tooltip: a, "aria-label": s }) {
	let c = o(() => {
		let t = Math.max(1, r ?? Math.max(...e.map((e) => e.col), 0) + 1), n = Math.max(1, Math.max(...e.map((e) => e.row), 0) + 1), i = e.map((e) => e.value);
		return {
			cols: t,
			rows: n,
			lo: i.length ? Math.min(...i) : 0,
			hi: i.length ? Math.max(...i) : 1
		};
	}, [e, r]), l = c.hi - c.lo || 1, u = .14;
	return /* @__PURE__ */ d(Y, {
		height: n,
		margin: {
			left: 4,
			right: 4,
			top: 4,
			bottom: 4
		},
		field: .02,
		sweep: "none",
		"aria-label": s,
		overlay: /* @__PURE__ */ d("div", {
			style: {
				position: "absolute",
				inset: 0,
				display: "flex",
				alignItems: "center",
				justifyContent: "center",
				pointerEvents: "none"
			},
			children: /* @__PURE__ */ d("div", {
				style: {
					position: "relative",
					height: "100%",
					aspectRatio: `${c.cols} / ${c.rows}`,
					maxWidth: "100%"
				},
				children: e.map((e) => /* @__PURE__ */ d("span", {
					style: {
						position: "absolute",
						left: `${(e.col + .5) / c.cols * 100}%`,
						top: `${(e.row + .5) / c.rows * 100}%`,
						transform: "translate(-50%, -50%)",
						color: "var(--dl-text-1)",
						fontFamily: "var(--dl-mono)",
						fontSize: 10,
						letterSpacing: "0.02em",
						opacity: e.value >= c.lo + l * .55 ? .9 : .55
					},
					children: e.label
				}, e.id))
			})
		}),
		tooltip: (e) => a ? a(e.datum) : `${e.datum.label} · ${i(e.datum.value)}`,
		draw: (n) => {
			let r = Math.min(n.W / c.cols, n.H / c.rows), i = (n.W - r * c.cols) / 2, a = (n.H - r * c.rows) / 2;
			for (let o of e) {
				let e = (i + (o.col + u / 2) * r) / n.W, s = (i + (o.col + 1 - u / 2) * r) / n.W, d = (a + (o.row + u / 2) * r) / n.H, f = (a + (o.row + 1 - u / 2) * r) / n.H, p = (o.value - c.lo) / l;
				n.rect(e, d, s, f, h(t), {
					id: "tiles",
					mode: "solid",
					alpha: .14 + .86 * p,
					white: .02 + .3 * p
				}), n.hitRect("tiles", o, e, d, s, f), n.hover?.datum === o && n.rect(e, d, s, f, h(t), {
					mode: "outline",
					alpha: 1,
					white: .5
				});
			}
		}
	});
}
function br({ data: e, color: t = "teal", length: n = 26, height: r = 280, tooltip: i, "aria-label": a }) {
	let o = Math.max(1e-9, ...e.map((e) => e.magnitude));
	return /* @__PURE__ */ d(Y, {
		height: r,
		field: .03,
		sweep: "none",
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum) : `${e.datum.magnitude.toFixed(1)} at ${Math.round(e.datum.angle)}°`,
		draw: (r) => {
			let i = h(t);
			for (let t of e) {
				let e = Math.min(1, Math.max(0, t.magnitude / o)), a = 5 + (n - 5) * e, s = t.angle * Math.PI / 180, c = t.x + a * Math.sin(s) / r.W, l = t.y - a * Math.cos(s) / r.H;
				r.line(t.x, t.y, c, l, i, {
					id: "vectors",
					alpha: .35 + .55 * e,
					white: .04 + .22 * e
				});
				for (let t of [-1, 1]) {
					let n = s + t * 2.5, o = c + a * .34 * Math.sin(n) / r.W, u = l - a * .34 * Math.cos(n) / r.H;
					r.line(c, l, o, u, i, {
						id: "vectors",
						alpha: .35 + .55 * e,
						white: .04 + .22 * e
					});
				}
				r.hitPoint("vectors", t, t.x, t.y, 11);
			}
		}
	});
}
// src/lib/charts/networks.tsx
var xr = Math.PI * 2, Sr = [
	"blue",
	"teal",
	"violet",
	"green",
	"orange",
	"pink",
	"yellow",
	"red",
	"slate"
], Cr = (e) => h(Sr[e % Sr.length] ?? "slate"), wr = (e, t, n, r) => ({
	x0: e,
	y0: t,
	x1: n,
	y1: r
}), Tr = (e) => e.length === 0 ? e : e.charAt(0).toUpperCase() + e.slice(1), Er = {
	start: "translate(0, -50%)",
	end: "translate(-100%, -50%)",
	center: "translate(-50%, -50%)",
	above: "translate(0, -100%)",
	aboveEnd: "translate(-100%, -100%)"
};
function Dr({ items: e }) {
	return e.length === 0 ? null : /* @__PURE__ */ d("div", {
		style: {
			position: "absolute",
			inset: 0
		},
		children: e.map((e) => /* @__PURE__ */ d("span", {
			style: {
				position: "absolute",
				left: `${e.x * 100}%`,
				top: `${e.y * 100}%`,
				transform: Er[e.at ?? "start"],
				maxWidth: e.maxWidth,
				overflow: "hidden",
				textOverflow: "ellipsis",
				whiteSpace: "nowrap",
				fontSize: e.size ?? 10,
				lineHeight: 1.2,
				color: e.color ?? "var(--dl-text-3)",
				pointerEvents: "none"
			},
			children: e.text
		}, e.id))
	});
}
var Or = "var(--dl-text-3)", kr = "var(--dl-text-1)", Ar = {}, jr = {};
function Mr(e, t, n, r, i) {
	let a = 1 - i;
	return a * a * a * e + 3 * a * a * i * t + 3 * a * i * i * n + i * i * i * r;
}
function Nr(e, t, n, r, i, a) {
	let o = (t - e) * .45, s = (n) => Mr(e, e + o, t - o, t, n), c = [];
	for (let e = 0; e <= 14; e++) {
		let t = e / 14;
		c.push([s(t), Mr(n, n, i, i, t)]);
	}
	c.push([t, a]);
	for (let e = 14; e >= 0; e--) {
		let t = e / 14;
		c.push([s(t), Mr(r, r, a, a, t)]);
	}
	let l = (n + r) / 2, u = (i + a) / 2;
	return {
		points: c,
		hits: [
			.34,
			.5,
			.66
		].map((e) => [s(e), Mr(l, l, u, u, e)])
	};
}
function Pr(e, t, n, r, i) {
	let a = new Map(e.map((e) => [e.id, e])), o = t.filter((e) => e.value > 0 && e.source !== e.target && a.has(e.source) && a.has(e.target)), s = /* @__PURE__ */ new Map(), c = /* @__PURE__ */ new Map();
	for (let t of e) s.set(t.id, []), c.set(t.id, []);
	for (let e of o) s.get(e.source)?.push(e), c.get(e.target)?.push(e);
	let l = new Map(e.map((e) => [e.id, c.get(e.id)?.length ?? 0])), u = new Map(e.map((e) => [e.id, 0])), d = e.filter((e) => (l.get(e.id) ?? 0) === 0).map((e) => e.id), f = new Set(e.map((e) => e.id));
	for (; d.length > 0;) {
		let e = d.shift();
		if (!f.delete(e)) continue;
		let t = u.get(e) ?? 0;
		for (let n of s.get(e) ?? []) {
			if (!f.has(n.target)) continue;
			u.set(n.target, Math.max(u.get(n.target) ?? 0, t + 1));
			let e = (l.get(n.target) ?? 0) - 1;
			l.set(n.target, e), e <= 0 && d.push(n.target);
		}
	}
	let p = /* @__PURE__ */ new Map();
	for (let t of e) {
		let e = (c.get(t.id) ?? []).reduce((e, t) => e + t.value, 0), n = (s.get(t.id) ?? []).reduce((e, t) => e + t.value, 0);
		p.set(t.id, Math.max(e, n));
	}
	let m = Math.max(1, ...Array.from(u.values(), (e) => e + 1)), g = Array(m).fill(0), _ = Array(m).fill(0);
	for (let t of e) {
		let e = Math.min(m - 1, u.get(t.id) ?? 0);
		g[e] = (g[e] ?? 0) + (p.get(t.id) ?? 0), _[e] = (_[e] ?? 0) + 1;
	}
	let v = .06, y = .016, b = 1 - v * 2, x = Math.max(1e-9, ...g), S = Math.max(0, ..._.map((e) => Math.max(0, e - 1) * y)), C = Math.max(5e-4, (b - S) / x), w = (e) => m === 1 ? .488 : .03 + e / (m - 1) * .9159999999999999, T = Array.from({ length: m }, () => []);
	for (let t of e) {
		let e = Math.min(m - 1, u.get(t.id) ?? 0), i = t.stage === void 0 ? void 0 : n[t.stage], a = {
			datum: t,
			value: p.get(t.id) ?? 0,
			depth: e,
			x0: w(e),
			x1: w(e) + .024,
			y0: 0,
			y1: 0,
			color: h(t.color ?? i, r)
		};
		T[e]?.push(a);
	}
	let E = [];
	for (let e of T) {
		let t = v + (b - (e.reduce((e, t) => e + t.value * C, 0) + Math.max(0, e.length - 1) * y)) / 2;
		for (let n of e) {
			let e = n.value * C;
			n.y0 = t, n.y1 = t + e, t += e + y, E.push(n);
		}
	}
	let D = new Map(E.map((e) => [e.datum.id, e])), O = /* @__PURE__ */ new Map(), k = /* @__PURE__ */ new Map();
	for (let e of E) {
		let t = e.datum.id;
		O.set(t, (s.get(t) ?? []).slice().sort((e, t) => (D.get(e.target)?.y0 ?? 0) - (D.get(t.target)?.y0 ?? 0))), k.set(t, (c.get(t) ?? []).slice().sort((e, t) => (D.get(e.source)?.y0 ?? 0) - (D.get(t.source)?.y0 ?? 0)));
	}
	let A = /* @__PURE__ */ new Map(), j = /* @__PURE__ */ new Map();
	for (let e of E) {
		let t = (O.get(e.datum.id) ?? []).reduce((e, t) => e + t.value, 0) * C;
		A.set(e.datum.id, e.y0 + Math.max(0, (e.y1 - e.y0 - t) / 2));
		let n = (k.get(e.datum.id) ?? []).reduce((e, t) => e + t.value, 0) * C;
		j.set(e.datum.id, e.y0 + Math.max(0, (e.y1 - e.y0 - n) / 2));
	}
	let M = [], N = /* @__PURE__ */ new Map();
	for (let e of E) for (let t of O.get(e.datum.id) ?? []) {
		let n = D.get(t.target);
		if (!n || n.x0 <= e.x1) continue;
		let a = t.value * C, o = A.get(e.datum.id) ?? e.y0;
		A.set(e.datum.id, o + a);
		let s = j.get(n.datum.id) ?? n.y0;
		j.set(n.datum.id, s + a);
		let c = `${t.source}->${t.target}`, l = (N.get(c) ?? 0) + 1;
		N.set(c, l);
		let { points: u, hits: d } = Nr(e.x1, n.x0, o, o + a, s, s + a);
		M.push({
			datum: t,
			key: l > 1 ? `${c}#${l}` : c,
			from: e.datum.label,
			to: n.datum.label,
			points: u,
			hits: d,
			color: i === "source" ? h(t.color, e.color) : h(t.color, r)
		});
	}
	return {
		nodes: E,
		links: M,
		cols: m
	};
}
function Fr({ nodes: e, links: t, height: n = 300, color: r = "blue", stageColors: i = Ar, linkColor: a = "source", labels: s = "name", unit: c, format: l = q, tooltipNode: p, tooltipLink: m, "aria-label": h }) {
	let g = o(() => Pr(e, t, i, r, a), [
		e,
		t,
		i,
		r,
		a
	]), _ = (e) => `${l(e)}${c ? ` ${c}` : ""}`, v = o(() => {
		if (s === "none") return [];
		let e = g.cols - 1;
		return g.nodes.map((t) => {
			let n = t.depth === e;
			return {
				id: t.datum.id,
				x: n ? t.x1 : t.x0,
				y: t.y0,
				at: n ? "aboveEnd" : "above",
				text: s === "value" ? `${t.datum.label} ${l(t.value)}` : t.datum.label,
				color: t.color,
				size: 10,
				maxWidth: "26%"
			};
		});
	}, [
		g,
		s,
		l
	]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		sweep: "x",
		focus: null,
		overlay: /* @__PURE__ */ d(Dr, { items: v }),
		"aria-label": h,
		tooltip: (e) => {
			let t = e.datum;
			return t.kind === "node" ? p ? p(t.node, t.value) : /* @__PURE__ */ f(u, { children: [
				/* @__PURE__ */ d("strong", { children: t.node.label }),
				" · ",
				_(t.value)
			] }) : m ? m(t.link) : /* @__PURE__ */ f(u, { children: [
				t.from,
				" → ",
				t.to,
				" · ",
				_(t.link.value)
			] });
		},
		draw: (e) => {
			let t = e.hover?.datum, n = t?.kind === "node" ? t.node.id : null, r = t?.kind === "link" ? t.key : null, i = t?.kind === "link" ? [t.link.source, t.link.target] : [];
			for (let t of g.links) {
				let i = r === null ? n === null || t.datum.source === n || t.datum.target === n : t.key === r;
				e.polygon(t.points, t.color, {
					mode: "texture",
					density: .45,
					alpha: i ? .6 : .09,
					id: t.key
				});
				for (let [n, r] of t.hits) e.hitPoint(t.key, {
					kind: "link",
					link: t.datum,
					key: t.key,
					from: t.from,
					to: t.to
				}, n, r, 9);
			}
			for (let t of g.nodes) {
				let a = n === null ? r === null || i.includes(t.datum.id) : t.datum.id === n;
				e.rect(t.x0, t.y0, t.x1, t.y1, t.color, {
					mode: "solid",
					id: t.datum.id,
					alpha: a ? .95 : .3,
					white: a ? .16 : 0
				}), a && (n !== null || r !== null) && e.rect(t.x0, t.y0, t.x1, t.y1, t.color, {
					mode: "outline",
					id: t.datum.id,
					alpha: .9,
					white: .35
				}), e.hitRect(t.datum.id, {
					kind: "node",
					node: t.datum,
					value: t.value
				}, t.x0, t.y0, t.x1, t.y1);
			}
		}
	});
}
function Ir(e, t) {
	let n = [], r = /* @__PURE__ */ new Map();
	for (let i of e) {
		let e = i.path.split(t).map((e) => e.trim()).filter(Boolean);
		if (e.length === 0) continue;
		let a = null, o = "";
		e.forEach((s, c) => {
			o = o ? `${o}${t}${s}` : s;
			let l = r.get(o);
			l || (l = {
				id: o,
				name: c === e.length - 1 && i.label ? i.label : s,
				depth: c + 1,
				parent: a,
				children: [],
				datum: {
					path: o,
					label: s
				},
				leaves: 0,
				color: "",
				x: 0,
				y: 0
			}, r.set(o, l), a ? a.children.push(l) : n.push(l)), c === e.length - 1 && i.label && (l.name = i.label), c === e.length - 1 && (l.datum = {
				path: o,
				label: l.name
			}), a = l;
		});
	}
	return {
		roots: n,
		index: r
	};
}
function Lr(e, t) {
	let { roots: n } = Ir(e, t);
	n.forEach((e, t) => e.color = Cr(t));
	let r = 1, i = (e) => {
		r = Math.max(r, e.depth);
		for (let t of e.children) t.color = e.color, i(t);
	};
	n.forEach(i);
	let a = (e) => (e.leaves = e.children.length === 0 ? 1 : e.children.reduce((e, t) => e + a(t), 0), e.leaves);
	n.forEach(a);
	let o = [], s = (e) => {
		e.children.length === 0 ? o.push(e) : e.children.forEach(s);
	};
	n.forEach(s), o.forEach((e, t) => {
		e.y = o.length <= 1 ? .5 : .05 + t / (o.length - 1) * .9;
	});
	let c = (e) => {
		e.children.length !== 0 && (e.children.forEach(c), e.y = e.children.reduce((e, t) => e + t.y, 0) / e.children.length);
	};
	n.forEach(c);
	let l = .02, u = [], d = (e) => {
		e.x = r <= 1 ? l : l + (e.depth - 1) / (r - 1) * .66, u.push(e), e.children.forEach(d);
	};
	n.forEach(d);
	let f = [];
	for (let e of u) {
		if (!e.parent) continue;
		let t = (e.parent.x + e.x) / 2;
		f.push({
			id: e.id,
			points: [
				[e.parent.x, e.parent.y],
				[t, e.parent.y],
				[t, e.y],
				[e.x, e.y]
			]
		});
	}
	return {
		nodes: u,
		edges: f,
		maxDepth: r
	};
}
function Rr({ data: e, delimiter: t = ".", height: n = 280, labels: r = !0, tooltip: i, "aria-label": a }) {
	let s = o(() => Lr(e, t), [e, t]), c = o(() => r ? s.nodes.map((e) => ({
		id: e.id,
		x: e.x + .008,
		y: e.y,
		text: e.name,
		color: e.children.length === 0 ? e.color : Or,
		size: 10,
		maxWidth: "30%"
	})) : [], [s, r]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		sweep: "x",
		overlay: /* @__PURE__ */ d(Dr, { items: c }),
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum.node, e.datum.depth, e.datum.leaves) : /* @__PURE__ */ f(u, { children: [
			/* @__PURE__ */ d("strong", { children: e.datum.node.label ?? e.datum.node.path }),
			" · depth ",
			e.datum.depth,
			" · ",
			e.datum.leaves,
			" ",
			e.datum.leaves === 1 ? "leaf" : "leaves"
		] }),
		draw: (e) => {
			for (let t of s.edges) e.polyline(t.points, h("slate"), {
				alpha: .5,
				id: t.id
			});
			for (let t of s.nodes) {
				let n = t.children.length === 0;
				e.dot(t.x, t.y, t.color, {
					size: n ? 3 : 2,
					id: t.id
				}), e.hitPoint(t.id, {
					node: t.datum,
					depth: t.depth,
					leaves: t.leaves
				}, t.x, t.y, 9);
			}
		}
	});
}
function zr(e, t) {
	let n = 0, r = -Infinity, i = Infinity;
	for (let t of e) n += t.area, r = Math.max(r, t.area), i = Math.min(i, t.area);
	if (!(n > 0) || !(t > 0) || !(i > 0)) return Infinity;
	let a = n * n, o = t * t;
	return Math.max(o * r / a, a / (o * i));
}
function Br(e, t) {
	let n = [], r = e.reduce((e, t) => e + Math.max(0, t.value), 0), i = (t.x1 - t.x0) * (t.y1 - t.y0);
	if (!(r > 0) || !(i > 0)) return n;
	let a = e.filter((e) => e.value > 0).map((e) => ({
		key: e.key,
		area: e.value / r * i
	})).sort((e, t) => t.area - e.area), o = { ...t }, s = 0;
	for (; s < a.length;) {
		let e = Math.min(o.x1 - o.x0, o.y1 - o.y0);
		if (!(e > 1e-9)) break;
		let t = [a[s]], r = a[s].area;
		for (s += 1; s < a.length;) {
			let n = a[s];
			if (zr(t, e) < zr([...t, n], e)) break;
			t.push(n), r += n.area, s += 1;
		}
		let i = o.y1 - o.y0, c = o.x1 - o.x0;
		if (c >= i) {
			let e = r / i, a = o.y0;
			for (let r of t) {
				let t = r.area / e;
				n.push({
					key: r.key,
					box: wr(o.x0, a, o.x0 + e, a + t)
				}), a += t;
			}
			o = wr(o.x0 + e, o.y0, o.x1, o.y1);
		} else {
			let e = r / c, i = o.x0;
			for (let r of t) {
				let t = r.area / e;
				n.push({
					key: r.key,
					box: wr(i, o.y0, i + t, o.y0 + e)
				}), i += t;
			}
			o = wr(o.x0, o.y0 + e, o.x1, o.y1);
		}
	}
	return n;
}
function Vr(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let r of e) {
		let e = r.path.split(t).map((e) => e.trim()).filter(Boolean)[0] ?? r.path, i = n.get(e);
		i ? i.push(r) : n.set(e, [r]);
	}
	let r = Br(Array.from(n, ([e, t]) => ({
		key: e,
		value: t.reduce((e, t) => e + Math.max(0, t.value), 0)
	})), wr(0, 0, 1, 1)), i = [], a = [], o = .004;
	return r.forEach((e, r) => {
		let s = n.get(e.key) ?? [], c = h(s[0]?.color, Sr[r % Sr.length] ?? "slate"), l = wr(e.box.x0 + o, e.box.y0 + o, Math.max(e.box.x0 + o, e.box.x1 - o), Math.max(e.box.y0 + o, e.box.y1 - o)), u = l.x1 - l.x0, d = l.y1 - l.y0;
		if (!(u > .01) || !(d > .01)) return;
		u > .14 && d > .16 && a.push({
			id: e.key,
			x: l.x0 + .006,
			y: l.y0 + .016,
			text: Tr(e.key),
			color: c
		});
		let f = wr(l.x0, l.y0 + (d > .14 ? .03 : 0), l.x1, l.y1), p = Br(s.map((e, t) => ({
			key: String(t),
			value: e.value
		})), f);
		for (let n of p) {
			let r = Number(n.key), a = s[r] ?? s[0];
			a && i.push({
				key: `${e.key}${t}${r}`,
				box: n.box,
				datum: a,
				color: c,
				shade: r % 4 * .04,
				group: e.key
			});
		}
	}), {
		cells: i,
		headings: a
	};
}
function Hr({ data: e, delimiter: t = ".", height: n = 300, labels: r = !0, unit: i, format: a = q, tooltip: s, "aria-label": c }) {
	let l = o(() => Vr(e, t), [e, t]), p = o(() => e.reduce((e, t) => e + Math.max(0, t.value), 0) || 1, [e]), m = (e) => `${a(e)}${i ? ` ${i}` : ""}`, h = o(() => {
		if (!r) return [];
		let e = l.headings.map((e) => ({
			id: `h:${e.id}`,
			x: e.x,
			y: e.y,
			text: e.text,
			color: e.color,
			size: 9
		}));
		for (let n of l.cells) {
			let r = n.box.x1 - n.box.x0, i = n.box.y1 - n.box.y0;
			if (r < .1 || i < .09 || r * i < .02) continue;
			let a = Tr(n.datum.path.split(t).slice(1).join(t) || n.datum.path);
			e.push({
				id: `c:${n.key}`,
				x: (n.box.x0 + n.box.x1) / 2,
				y: (n.box.y0 + n.box.y1) / 2,
				at: "center",
				text: a,
				color: kr,
				size: 10,
				maxWidth: `${Math.max(4, r * 100 - 4)}%`
			});
		}
		return e;
	}, [
		l,
		r,
		t
	]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		sweep: "x",
		field: 0,
		overlay: /* @__PURE__ */ d(Dr, { items: h }),
		"aria-label": c,
		tooltip: (e) => s ? s(e.datum.datum, e.datum.share) : /* @__PURE__ */ f(u, { children: [
			e.datum.datum.path.replaceAll(t, " / "),
			" · ",
			m(e.datum.datum.value),
			" ·",
			" ",
			Math.round(e.datum.share * 100),
			"%"
		] }),
		draw: (e) => {
			let t = e.pitch * .8 / e.W, n = e.pitch * .8 / e.H;
			for (let r of l.cells) {
				let i = r.box.x0 + t, a = r.box.y0 + n, o = Math.max(i, r.box.x1 - t), s = Math.max(a, r.box.y1 - n);
				e.rect(i, a, o, s, r.color, {
					mode: "texture",
					density: .5,
					id: r.key,
					white: r.shade
				}), e.rect(i, a, o, s, r.color, {
					mode: "outline",
					id: r.key,
					alpha: .85,
					white: .2
				}), e.hitRect(r.key, {
					datum: r.datum,
					share: r.datum.value / p
				}, i, a, o, s);
			}
		}
	});
}
function Ur(e, t, n) {
	let r = {
		id: "",
		name: "",
		depth: 0,
		value: 0,
		children: [],
		datum: {
			path: "",
			value: 0
		},
		color: h(n),
		a0: 0,
		a1: xr
	}, i = /* @__PURE__ */ new Map([["", r]]);
	for (let n of e) {
		if (!(n.value > 0)) continue;
		let e = n.path.split(t).map((e) => e.trim()).filter(Boolean);
		if (e.length === 0) continue;
		let a = r, o = "";
		e.forEach((r, s) => {
			o = o ? `${o}${t}${r}` : r;
			let c = i.get(o);
			c || (c = {
				id: o,
				name: r,
				depth: s + 1,
				value: 0,
				children: [],
				datum: {
					path: o,
					value: 0
				},
				color: a.children.length === 0 && s === 0 ? Cr(i.size) : a.color,
				a0: 0,
				a1: 0
			}, i.set(o, c), a.children.push(c)), s === e.length - 1 && (c.datum = n), a = c;
		});
	}
	r.children.forEach((e, t) => e.color = h(e.datum.color, Sr[t % Sr.length] ?? "slate"));
	let a = (e) => {
		for (let t of e.children) t.color = h(t.datum.color, e.color), a(t);
	};
	r.children.forEach(a);
	let o = (e) => (e.value = e.children.length === 0 ? Math.max(0, e.datum.value) : e.children.reduce((e, t) => e + o(t), 0), e.value);
	o(r);
	let s = (e) => {
		e.children.length > 0 && (e.datum = {
			path: e.id,
			value: e.value
		}), e.children.forEach(s);
	};
	s(r);
	let c = (e) => {
		let t = e.a0, n = e.value || 1;
		for (let r of e.children) {
			let i = r.value / n * (e.a1 - e.a0);
			r.a0 = t, r.a1 = t + i, t += i, c(r);
		}
	};
	c(r);
	let l = [], u = 0, d = (e) => {
		e.depth > 0 && (l.push(e), u = Math.max(u, e.depth));
		for (let t of e.children) d(t);
	};
	return d(r), {
		root: r,
		sectors: l,
		maxDepth: u
	};
}
function Wr({ data: e, delimiter: t = ".", height: n = 300, donut: r = .2, centre: i, unit: a, format: s = q, tooltip: c, "aria-label": l }) {
	let p = o(() => Ur(e, t, "blue"), [e, t]), m = p.root.value || 1, h = (e) => `${s(e)}${a ? ` ${a}` : ""}`;
	return /* @__PURE__ */ d(Y, {
		height: n,
		sweep: "radial",
		field: 0,
		overlay: i,
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum.datum, e.datum.share) : /* @__PURE__ */ f(u, { children: [
			e.datum.datum.path.replaceAll(t, " / "),
			" · ",
			h(e.datum.datum.value),
			" ·",
			" ",
			Math.round(e.datum.share * 100),
			"%"
		] }),
		draw: (e) => {
			let t = Math.min(e.W, e.H) / 2 - 3, n = t * Math.min(.7, Math.max(0, r)), i = (t - n) / Math.max(1, p.maxDepth);
			for (let t of p.sectors) {
				let r = n + (t.depth - 1) * i + e.pitch * .45, a = n + t.depth * i - e.pitch * .45;
				if (a <= r) continue;
				let o = t.depth === 1 ? .004 : .006, s = t.a0 + o / 2, c = t.a1 - o / 2;
				c <= s || (e.arc(.5, .5, r, a, s, c, t.color, {
					mode: "solid",
					id: t.id,
					alpha: .85,
					white: .03 + .05 * (t.depth - 1)
				}), e.hitArc(t.id, {
					datum: t.datum,
					depth: t.depth,
					share: t.value / m
				}, .5, .5, r, a, s, c));
			}
		}
	});
}
function Gr(e, t, n, r, i) {
	let a = [], o = (e) => (e[0] - t) * r + (e[1] - n) * i;
	for (let t = 0; t < e.length; t++) {
		let n = e[t], r = e[(t + 1) % e.length], i = o(n), s = o(r), c = i <= 0, l = s <= 0;
		if (c && a.push(n), c !== l && i !== s) {
			let e = i / (i - s);
			a.push([n[0] + (r[0] - n[0]) * e, n[1] + (r[1] - n[1]) * e]);
		}
	}
	return a;
}
function Kr(e) {
	let t = 0;
	for (let n = 0; n < e.length; n++) {
		let r = e[n], i = e[(n + 1) % e.length];
		t += r[0] * i[1] - i[0] * r[1];
	}
	return Math.abs(t) / 2;
}
function qr(e) {
	let t = [
		[0, 0],
		[1, 0],
		[1, 1],
		[0, 1]
	];
	return e.map((n) => {
		let r = t;
		for (let t of e) {
			if (t === n) continue;
			let e = t.x - n.x, i = t.y - n.y;
			if ((e !== 0 || i !== 0) && (r = Gr(r, (n.x + t.x) / 2, (n.y + t.y) / 2, e, i), r.length === 0)) break;
		}
		return {
			seed: n,
			points: r,
			area: Kr(r)
		};
	});
}
function Jr({ seeds: e, height: t = 300, color: n = "teal", labels: r = !0, tooltip: i, "aria-label": a }) {
	let s = o(() => qr(e), [e]), c = o(() => r ? e.map((e) => ({
		id: e.id,
		x: e.x,
		y: e.y + (e.y > .8 ? -.03 : .03),
		at: "center",
		text: e.label,
		color: kr,
		size: 9,
		maxWidth: "24%"
	})) : [], [e, r]);
	return /* @__PURE__ */ d(Y, {
		height: t,
		sweep: "x",
		field: .03,
		overlay: /* @__PURE__ */ d(Dr, { items: c }),
		"aria-label": a,
		tooltip: (e) => i ? i(e.datum.seed, e.datum.area) : /* @__PURE__ */ f(u, { children: [
			/* @__PURE__ */ d("strong", { children: e.datum.seed.label }),
			" · nearest seed · ",
			Math.round(e.datum.area * 100),
			"% of the plane"
		] }),
		draw: (e) => {
			let t = e.W * e.H;
			for (let r of s) {
				let i = h(r.seed.color, n);
				r.points.length >= 3 && (e.polygon(r.points, i, {
					mode: "texture",
					density: .45,
					alpha: .5,
					id: r.seed.id
				}), e.polygon(r.points, i, {
					mode: "outline",
					alpha: .95,
					white: .42,
					id: r.seed.id
				})), e.dot(r.seed.x, r.seed.y, i, {
					size: 2,
					id: r.seed.id
				});
				let a = Math.max(9, Math.min(26, Math.sqrt(Math.max(1e-4, r.area) * t) / 1.8));
				e.hitPoint(r.seed.id, {
					seed: r.seed,
					area: r.area
				}, r.seed.x, r.seed.y, a);
			}
		}
	});
}
function Yr(e, t, n, r, i) {
	let a = e.length, o = new Map(e.map((e, t) => [e.id, t])), s = Array(a).fill(0), c = Array(a).fill(0), l = Array(a).fill(0);
	e.forEach((e, t) => {
		let n = t / Math.max(1, a) * xr, r = .2 + t * 7 % 5 * .02;
		s[t] = .5 + Math.cos(n) * r, c[t] = .5 + Math.sin(n) * r;
	});
	let u = [];
	for (let e of t) {
		let t = o.get(e.source), n = o.get(e.target);
		t !== void 0 && n !== void 0 && t !== n && (u.push({
			a: t,
			b: n,
			datum: e
		}), l[t] = (l[t] ?? 0) + 1, l[n] = (l[n] ?? 0) + 1);
	}
	let d = 1.05 / Math.sqrt(Math.max(2, a));
	for (let e = 0; e < n; e++) {
		let t = .12 * (1 - e / n) ** 2 + .0015, r = Array(a).fill(0), i = Array(a).fill(0);
		for (let e = 0; e < a; e++) for (let t = e + 1; t < a; t++) {
			let n = (s[e] ?? 0) - (s[t] ?? 0), a = (c[e] ?? 0) - (c[t] ?? 0), o = Math.hypot(n, a), l = n, u = a;
			o < 1e-4 && (l = (e * 13 + t * 7) % 11 / 11 - .5, u = (e * 5 + t * 17) % 13 / 13 - .5, o = Math.hypot(l, u) || 1e-4);
			let f = d * d / o, p = l / o * f, m = u / o * f;
			r[e] = (r[e] ?? 0) + p, i[e] = (i[e] ?? 0) + m, r[t] = (r[t] ?? 0) - p, i[t] = (i[t] ?? 0) - m;
		}
		for (let e of u) {
			let t = (s[e.a] ?? 0) - (s[e.b] ?? 0), n = (c[e.a] ?? 0) - (c[e.b] ?? 0), a = Math.max(1e-4, Math.hypot(t, n)), o = a * a / d, l = t / a * o, u = n / a * o;
			r[e.a] = (r[e.a] ?? 0) - l, i[e.a] = (i[e.a] ?? 0) - u, r[e.b] = (r[e.b] ?? 0) + l, i[e.b] = (i[e.b] ?? 0) + u;
		}
		for (let e = 0; e < a; e++) {
			r[e] = (r[e] ?? 0) + (.5 - (s[e] ?? 0)) * .35, i[e] = (i[e] ?? 0) + (.5 - (c[e] ?? 0)) * .35;
			let n = Math.hypot(r[e] ?? 0, i[e] ?? 0) || 1e-9, a = Math.min(n, t) / n;
			s[e] = (s[e] ?? 0) + (r[e] ?? 0) * a, c[e] = (c[e] ?? 0) + (i[e] ?? 0) * a;
		}
	}
	let f = Infinity, p = -Infinity, m = Infinity, g = -Infinity;
	for (let e = 0; e < a; e++) f = Math.min(f, s[e] ?? 0), p = Math.max(p, s[e] ?? 0), m = Math.min(m, c[e] ?? 0), g = Math.max(g, c[e] ?? 0);
	Number.isFinite(f) || (f = 0, p = 1, m = 0, g = 1);
	let _ = p - f, v = g - m, y = _ > 1e-6 ? .88 / _ : Infinity, b = v > 1e-6 ? .88 / v : Infinity, x = Number.isFinite(Math.min(y, b)) ? Math.min(y, b) : 1, S = (f + p) / 2, C = (m + g) / 2, w = e.map((e, t) => {
		let n = l[t] ?? 0;
		return {
			datum: e,
			x: .5 + ((s[t] ?? 0) - S) * x,
			y: .5 + ((c[t] ?? 0) - C) * x,
			degree: n,
			color: h(e.color ?? (e.group ? r[e.group] : void 0), i),
			size: n >= 4 ? 3 : n >= 2 ? 2 : 1
		};
	});
	return {
		nodes: w,
		links: u.map((e, t) => {
			let n = w[e.a], r = w[e.b];
			return {
				datum: e.datum,
				key: `l${t}`,
				x0: n.x,
				y0: n.y,
				x1: r.x,
				y1: r.y,
				a: e.a,
				b: e.b
			};
		}).filter((e) => Number.isFinite(e.x0) && Number.isFinite(e.y0))
	};
}
function Xr({ nodes: e, links: t, height: n = 300, iterations: r = 320, colors: i = jr, labels: a = !0, tooltipNode: s, tooltipLink: c, "aria-label": l }) {
	let p = o(() => Yr(e, t, r, i, "blue"), [
		e,
		t,
		r,
		i
	]), m = o(() => {
		let n = /* @__PURE__ */ new Map();
		for (let t of e) n.set(t.id, /* @__PURE__ */ new Set());
		for (let e of t) n.get(e.source)?.add(e.target), n.get(e.target)?.add(e.source);
		return n;
	}, [e, t]), g = o(() => a ? [...p.nodes].sort((e, t) => t.degree - e.degree).slice(0, 8).map((e) => ({
		id: e.datum.id,
		x: e.x > .68 ? e.x - .012 : e.x + .012,
		y: e.y,
		at: e.x > .68 ? "end" : "start",
		text: e.datum.label ?? e.datum.id,
		color: Or,
		size: 9,
		maxWidth: "24%"
	})) : [], [p, a]), _ = o(() => new Map(e.map((e) => [e.id, e.label ?? e.id])), [e]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		sweep: "x",
		focus: null,
		overlay: /* @__PURE__ */ d(Dr, { items: g }),
		"aria-label": l,
		tooltip: (e) => {
			let t = e.datum;
			return t.kind === "node" ? s ? s(t.node, t.degree) : /* @__PURE__ */ f(u, { children: [
				/* @__PURE__ */ d("strong", { children: t.node.label ?? t.node.id }),
				" · ",
				t.degree,
				" ",
				t.degree === 1 ? "link" : "links"
			] }) : c ? c(t.link) : /* @__PURE__ */ f(u, { children: [
				t.from,
				" — ",
				t.to
			] });
		},
		draw: (e) => {
			let t = e.hover?.datum, n = t?.kind === "node" ? t.node.id : null, r = t?.kind === "link" ? t.link : null, i = n ? m.get(n) ?? /* @__PURE__ */ new Set() : null, a = new Set(n ? [n, ...i ?? []] : []);
			r && a.add(r.source).add(r.target);
			for (let t of p.links) {
				let i = n ? t.datum.source === n || t.datum.target === n : !r || t.datum === r;
				e.line(t.x0, t.y0, t.x1, t.y1, h("slate"), {
					dash: 3,
					alpha: i ? n || r ? .85 : .5 : .08,
					white: i && (n || r) ? .18 : 0,
					id: t.key
				}), e.hitPoint(t.key, {
					kind: "link",
					link: t.datum,
					from: _.get(t.datum.source) ?? t.datum.source,
					to: _.get(t.datum.target) ?? t.datum.target
				}, (t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2, 7);
			}
			for (let t of p.nodes) {
				let i = t.datum.id, o = n || r ? a.has(i) : !0, s = n === i;
				e.dot(t.x, t.y, t.color, {
					size: t.size,
					id: i,
					alpha: o ? 1 : .2,
					ring: s ? h("slate") : void 0
				}), e.hitPoint(i, {
					kind: "node",
					node: t.datum,
					degree: t.degree
				}, t.x, t.y, 10);
			}
		}
	});
}
// src/lib/charts/facets.tsx
function Zr({ labels: e, groups: t, columns: n = 2, height: r = 112, max: i, color: a = "teal", format: o = q, tooltip: s, "aria-label": c }) {
	let l = Math.max(1e-9, i ?? Math.max(0, ...t.flatMap((e) => e.values))), p = h(a), m = Math.max(1, n), g = Math.max(1, Math.ceil(t.length / m));
	return /* @__PURE__ */ d("div", {
		role: "group",
		"aria-label": c,
		style: {
			display: "grid",
			gridTemplateColumns: `repeat(${m}, minmax(0, 1fr))`,
			gap: "10px 12px"
		},
		children: t.map((t, n) => {
			let i = n % m, a = Math.floor(n / m);
			return /* @__PURE__ */ f("div", {
				style: { minWidth: 0 },
				children: [/* @__PURE__ */ f("div", {
					style: {
						display: "flex",
						alignItems: "center",
						gap: 6,
						marginBottom: 1,
						color: "var(--dl-text-3)",
						fontSize: 12
					},
					children: [/* @__PURE__ */ d("span", {
						style: {
							flex: "none",
							width: 7,
							height: 7,
							borderRadius: 2,
							background: p
						},
						"aria-hidden": !0
					}), /* @__PURE__ */ d("span", {
						style: {
							overflow: "hidden",
							textOverflow: "ellipsis",
							whiteSpace: "nowrap"
						},
						children: t.label
					})]
				}), /* @__PURE__ */ d(Y, {
					height: r,
					x: {
						type: "band",
						domain: e,
						hideTicks: a < g - 1
					},
					y: {
						min: 0,
						max: l,
						format: o,
						hideTicks: i > 0
					},
					margin: {
						left: 36,
						right: 6,
						top: 2,
						bottom: 18
					},
					"aria-label": `${c ?? "Small multiples"} · ${t.label}`,
					tooltip: (e) => s ? s(e.datum) : /* @__PURE__ */ f(u, { children: [
						e.datum.group.label,
						" · ",
						e.datum.label,
						" · ",
						o(e.datum.value)
					] }),
					draw: (n, r, i) => {
						let a = t.values.map((t, n) => [r(e[n] ?? String(n)), i(t)]);
						a.length !== 0 && (n.area(a, i(0), p, {
							mode: "texture",
							density: .3,
							id: t.id,
							alpha: .9
						}), n.polyline(a, p, { id: t.id }), t.values.forEach((r, i) => {
							let [o, s] = a[i];
							n.dot(o, s, p, {
								size: 1,
								id: t.id,
								white: .3
							}), n.hitPoint(t.id, {
								group: t,
								label: e[i] ?? String(i),
								value: r
							}, o, s, 9);
						}));
					}
				})]
			}, t.id);
		})
	});
}
function Qr({ data: e, xLabel: t, yLabel: n, height: r = 250, color: i = "blue", bins: a = 14, format: s = q, "aria-label": c }) {
	let l = h(i), p = o(() => {
		let t = e.map((e) => e.x), n = e.map((e) => e.y), [r, i] = J(t, .06), [o, s] = J(n, .06), c = Math.max(2, Math.min(40, Math.round(a))), l = (e, t, n) => {
			let r = Array.from({ length: c }, () => 0), i = n - t || 1;
			for (let n of e) {
				let e = Math.min(c - 1, Math.max(0, Math.floor((n - t) / i * c)));
				r[e] = (r[e] ?? 0) + 1;
			}
			return r;
		}, u = l(t, r, i), d = l(n, o, s);
		return {
			xLo: r,
			xHi: i,
			yLo: o,
			yHi: s,
			n: c,
			xc: u,
			yc: d,
			xMax: Math.max(1, ...u),
			yMax: Math.max(1, ...d)
		};
	}, [e, a]), m = (p.xHi - p.xLo) / p.n, g = (p.yHi - p.yLo) / p.n;
	return /* @__PURE__ */ f("div", {
		style: {
			display: "grid",
			gridTemplateColumns: "minmax(0, 1fr) 58px",
			gridTemplateRows: "52px auto",
			minWidth: 0
		},
		children: [
			/* @__PURE__ */ d("div", {
				style: { minWidth: 0 },
				children: /* @__PURE__ */ d(Y, {
					height: 52,
					x: {
						min: p.xLo,
						max: p.xHi,
						hideTicks: !0
					},
					y: {
						min: 0,
						max: p.xMax,
						hideTicks: !0
					},
					margin: {
						left: 38,
						right: 8,
						top: 2,
						bottom: 4
					},
					"aria-label": `${c ?? "Scatter"} · x distribution`,
					tooltip: (e) => /* @__PURE__ */ f(u, { children: [
						s(e.datum.lo),
						"–",
						s(e.datum.hi),
						" · ",
						e.datum.count,
						" points"
					] }),
					draw: (e, t, n) => {
						p.xc.forEach((r, i) => {
							if (r === 0) return;
							let a = p.xLo + i * m, o = a + m, s = t(a), c = t(o), u = n(r);
							e.rect(s, u, c, n(0), l, {
								mode: "solid",
								alpha: .5,
								id: "x-hist"
							}), e.line(s, u, c, u, l, {
								alpha: .9,
								id: "x-hist"
							}), e.hitRect("x-hist", {
								lo: a,
								hi: o,
								count: r
							}, s, u, c, n(0));
						});
					}
				})
			}),
			/* @__PURE__ */ f("div", {
				style: {
					display: "flex",
					alignItems: "flex-end",
					justifyContent: "flex-end",
					padding: "0 6px 6px",
					color: "var(--dl-text-4)",
					fontSize: 11
				},
				children: ["n=", e.length]
			}),
			/* @__PURE__ */ d("div", {
				style: { minWidth: 0 },
				children: /* @__PURE__ */ d(Y, {
					height: r,
					x: {
						min: p.xLo,
						max: p.xHi,
						format: s,
						label: t
					},
					y: {
						min: p.yLo,
						max: p.yHi,
						format: s,
						label: n
					},
					margin: {
						left: 38,
						right: 8,
						top: 22,
						bottom: 40
					},
					"aria-label": c ?? "Scatter with marginal histograms",
					tooltip: (e) => /* @__PURE__ */ f(u, { children: [
						e.datum.label ? `${e.datum.label} · ` : "",
						s(e.datum.x),
						", ",
						s(e.datum.y)
					] }),
					draw: (t, n, r) => {
						for (let i of e) {
							let e = n(i.x), a = r(i.y);
							t.dot(e, a, l, {
								size: 2,
								id: "points",
								alpha: .9
							}), t.hitPoint("points", i, e, a, 8);
						}
					}
				})
			}),
			/* @__PURE__ */ d("div", {
				style: { minWidth: 0 },
				children: /* @__PURE__ */ d(Y, {
					height: r,
					x: {
						min: 0,
						max: p.yMax,
						hideTicks: !0
					},
					y: {
						min: p.yLo,
						max: p.yHi,
						hideTicks: !0
					},
					margin: {
						left: 2,
						right: 4,
						top: 22,
						bottom: 40
					},
					"aria-label": `${c ?? "Scatter"} · y distribution`,
					tooltip: (e) => /* @__PURE__ */ f(u, { children: [
						s(e.datum.lo),
						"–",
						s(e.datum.hi),
						" · ",
						e.datum.count,
						" points"
					] }),
					draw: (e, t, n) => {
						p.yc.forEach((r, i) => {
							if (r === 0) return;
							let a = p.yLo + i * g, o = a + g, s = n(a), c = n(o), u = t(r);
							e.rect(0, c, u, s, l, {
								mode: "solid",
								alpha: .5,
								id: "y-hist"
							}), e.line(u, c, u, s, l, {
								alpha: .9,
								id: "y-hist"
							}), e.hitRect("y-hist", {
								lo: a,
								hi: o,
								count: r
							}, 0, c, u, s);
						});
					}
				})
			})
		]
	});
}
function $r({ labels: e, series: t, height: n = 250, color: r = "slate", meanColor: i = "yellow", format: a = q, meanLabel: s = "Mean", "aria-label": c }) {
	let l = o(() => e.map((e, n) => t.length === 0 ? 0 : t.reduce((e, t) => e + (t.values[n] ?? 0), 0) / t.length), [e, t]), p = Math.max(1e-9, ...t.flatMap((e) => e.values), ...l), m = h(r), g = h(i);
	return /* @__PURE__ */ f("div", {
		style: { minWidth: 0 },
		children: [/* @__PURE__ */ d(Y, {
			height: n,
			x: {
				type: "band",
				domain: e,
				padding: 0
			},
			y: {
				min: 0,
				max: p,
				format: a
			},
			"aria-label": c ?? "Overlay summary",
			tooltip: (e) => /* @__PURE__ */ f(u, { children: [
				e.datum.label,
				" · ",
				s,
				" ",
				a(e.datum.mean),
				e.datum.count > 1 ? ` · ${e.datum.count} runs` : ""
			] }),
			draw: (n, r, i) => {
				for (let a of t) {
					let t = e.map((e, t) => [r(e), i(a.values[t] ?? 0)]);
					t.length > 1 && n.polyline(t, m, {
						alpha: .32,
						id: a.id
					});
				}
				let a = e.map((e, t) => [r(e), i(l[t] ?? 0)]), o = n.pitch / n.H;
				for (let e of [
					-1,
					0,
					1
				]) n.polyline(a.map(([t, n]) => [t, n + e * o]), g, {
					id: "mean",
					alpha: e === 0 ? 1 : .55
				});
				for (let [e, t] of a) n.dot(e, t, g, {
					size: 1,
					id: "mean",
					white: .35
				});
				e.forEach((r, a) => {
					n.hit("mean", {
						label: r,
						mean: l[a] ?? 0,
						count: t.length
					}, {
						kind: "column",
						x0: n.px(a / e.length),
						x1: n.px((a + 1) / e.length)
					}, {
						x: n.px((a + .5) / e.length),
						y: n.py(i(l[a] ?? 0))
					});
				});
			}
		}), /* @__PURE__ */ f("div", {
			style: {
				display: "flex",
				alignItems: "center",
				gap: 16,
				marginTop: 2,
				fontSize: 12,
				color: "var(--dl-text-3)"
			},
			children: [/* @__PURE__ */ f("span", {
				style: {
					display: "inline-flex",
					alignItems: "center",
					gap: 6
				},
				children: [
					/* @__PURE__ */ d("i", {
						style: {
							width: 14,
							height: 2,
							background: m,
							opacity: .4,
							borderRadius: 1
						},
						"aria-hidden": !0
					}),
					t.length,
					" runs"
				]
			}), /* @__PURE__ */ f("span", {
				style: {
					display: "inline-flex",
					alignItems: "center",
					gap: 6
				},
				children: [/* @__PURE__ */ d("i", {
					style: {
						width: 14,
						height: 2,
						background: g,
						borderRadius: 1
					},
					"aria-hidden": !0
				}), s]
			})]
		})]
	});
}
function ei({ data: e, height: t = 230, overviewHeight: n = 54, color: r = "teal", initialRange: i, format: a = q, "aria-label": l }) {
	let [p, m] = c(() => {
		let e = ni(i?.[0] ?? .22), t = ni(i?.[1] ?? .58);
		return [Math.min(e, t), Math.max(e, t)];
	}), g = s(null), _ = h(r), v = Math.max(1, e.length), y = Math.max(1, v - 1), b = Math.max(1e-9, ...e.map((e) => e.value)), x = p[0] * y, S = p[1] * y, C = Math.max(0, Math.floor(x) - 1), w = Math.min(v - 1, Math.ceil(S) + 1), T = o(() => {
		let e = S - x;
		return e > 0 ? Array.from({ length: 5 }, (t, n) => x + e * n / 4) : [x];
	}, [x, S]), E = (t) => e[Math.round(t)]?.label ?? "", D = (e) => {
		let t = e.currentTarget.getBoundingClientRect();
		return t.width > 0 ? ni((e.clientX - t.left) / t.width) : 0;
	}, O = (e) => {
		let t = D(e), [n, r] = p;
		g.current = t >= n && t <= r ? {
			mode: "move",
			anchor: t,
			start: n,
			end: r
		} : {
			mode: "select",
			anchor: t,
			start: t,
			end: t
		}, e.currentTarget.setPointerCapture(e.pointerId), e.preventDefault();
	}, k = (e) => {
		let t = g.current;
		if (!t) return;
		let n = D(e);
		if (t.mode === "select") {
			let e = Math.min(t.anchor, n), r = Math.max(t.anchor, n);
			m(r - e < .04 ? [ni(e - .02), ni(r + .02)] : [e, r]);
		} else {
			let e = t.end - t.start, r = ni(t.start + (n - t.anchor), 0, 1 - e);
			m([r, r + e]);
		}
	}, A = (e) => {
		g.current?.mode === "select" && m(([e, t]) => t - e >= .05 ? [e, t] : [ni((e + t) / 2 - .04), ni((e + t) / 2 + .04)]), g.current = null, e.currentTarget.hasPointerCapture(e.pointerId) && e.currentTarget.releasePointerCapture(e.pointerId);
	};
	return /* @__PURE__ */ f("div", {
		style: {
			display: "flex",
			flexDirection: "column",
			gap: 6,
			minWidth: 0
		},
		children: [
			/* @__PURE__ */ d(Y, {
				height: t,
				x: {
					min: x,
					max: S > x ? S : x + 1,
					ticks: T,
					format: E
				},
				y: {
					min: 0,
					max: b,
					format: a
				},
				"aria-label": l ?? "Detail and context",
				tooltip: (e) => /* @__PURE__ */ f(u, { children: [
					e.datum.label,
					" · ",
					a(e.datum.value)
				] }),
				draw: (t, n, r) => {
					let i = [];
					for (let t = C; t <= w; t++) {
						let a = e[t];
						a && i.push([n(t), r(a.value)]);
					}
					if (i.length !== 0) {
						t.area(i, r(0), _, {
							mode: "texture",
							density: .26,
							id: "detail"
						}), t.polyline(i, _, { id: "detail" });
						for (let i = C; i <= w; i++) {
							let a = e[i];
							if (!a) continue;
							let o = n(i), s = r(a.value);
							t.dot(o, s, _, {
								size: 1,
								id: "detail",
								white: .3
							}), t.hitPoint("detail", a, o, s, 9);
						}
					}
				}
			}),
			/* @__PURE__ */ f("div", {
				style: {
					display: "flex",
					justifyContent: "space-between",
					gap: 12,
					fontSize: 11.5,
					color: "var(--dl-text-3)"
				},
				children: [/* @__PURE__ */ f(Ve, {
					as: "span",
					size: "xs",
					tone: "muted",
					truncate: !0,
					children: [
						E(p[0] * y),
						" – ",
						E(p[1] * y)
					]
				}), /* @__PURE__ */ d(Ve, {
					as: "span",
					size: "xs",
					tone: "faint",
					children: "drag the window"
				})]
			}),
			/* @__PURE__ */ d(Y, {
				height: n,
				x: {
					min: 0,
					max: y,
					hideTicks: !0
				},
				y: {
					min: 0,
					max: b,
					hideTicks: !0
				},
				margin: {
					left: 4,
					right: 4,
					top: 4,
					bottom: 4
				},
				"aria-label": `${l ?? "Chart"} · overview`,
				overlay: /* @__PURE__ */ d("div", {
					style: {
						position: "absolute",
						inset: 0,
						pointerEvents: "auto",
						cursor: "crosshair",
						touchAction: "none"
					},
					onPointerDown: O,
					onPointerMove: k,
					onPointerUp: A,
					onPointerCancel: A,
					children: /* @__PURE__ */ f("div", {
						style: {
							position: "absolute",
							left: `${p[0] * 100}%`,
							width: `${(p[1] - p[0]) * 100}%`,
							top: 0,
							bottom: 0,
							boxSizing: "border-box",
							background: "var(--dl-hover)",
							borderTop: "1px solid var(--dl-text-3)",
							borderBottom: "1px solid var(--dl-text-3)",
							pointerEvents: "none"
						},
						children: [/* @__PURE__ */ d("span", { style: {
							position: "absolute",
							left: 0,
							top: 0,
							bottom: 0,
							width: 3,
							background: "var(--dl-text-2)"
						} }), /* @__PURE__ */ d("span", { style: {
							position: "absolute",
							right: 0,
							top: 0,
							bottom: 0,
							width: 3,
							background: "var(--dl-text-2)"
						} })]
					})
				}),
				draw: (t, n, r) => {
					let i = e.map((e, t) => [n(t), r(e.value)]);
					i.length !== 0 && (t.area(i, r(0), _, {
						mode: "texture",
						density: .2,
						id: "overview",
						alpha: .7
					}), t.polyline(i, _, {
						id: "overview",
						alpha: .8
					}));
				}
			})
		]
	});
}
function ti({ categories: e, labels: t, height: n = 220, format: r = q, "aria-label": i }) {
	let [a, o] = c(null), s = Math.max(1e-9, ...e.map((e) => e.total)), l = Math.max(1e-9, ...e.flatMap((e) => e.values));
	return /* @__PURE__ */ f("div", {
		style: { minWidth: 0 },
		children: [/* @__PURE__ */ f("div", {
			style: {
				display: "grid",
				gridTemplateColumns: "minmax(0, 0.85fr) minmax(0, 1.35fr)",
				gap: 12,
				alignItems: "start"
			},
			children: [/* @__PURE__ */ d(Y, {
				height: n,
				x: {
					type: "band",
					domain: e.map((e) => e.label)
				},
				y: {
					min: 0,
					max: s,
					format: r
				},
				margin: {
					left: 42,
					right: 6,
					top: 6,
					bottom: 22
				},
				focus: a,
				onFocusChange: o,
				"aria-label": `${i ?? "Linked views"} · totals`,
				tooltip: (e) => /* @__PURE__ */ f(u, { children: [
					e.datum.label,
					" · ",
					r(e.datum.total)
				] }),
				draw: (t, n, r) => {
					for (let i of e) {
						let e = n.start(i.label), a = e + n.bandwidth, o = r(i.total);
						t.rect(e, o, a, r(0), h(i.color), {
							id: i.id,
							mode: "solid",
							alpha: .85
						}), t.line(e, o, a, o, h(i.color), {
							id: i.id,
							white: .5,
							alpha: 1
						}), t.hitRect(i.id, i, e, o, a, r(0));
					}
				}
			}), /* @__PURE__ */ d(Y, {
				height: n,
				x: {
					type: "band",
					domain: t
				},
				y: {
					min: 0,
					max: l,
					format: r
				},
				margin: {
					left: 40,
					right: 6,
					top: 6,
					bottom: 22
				},
				focus: a,
				onFocusChange: o,
				"aria-label": `${i ?? "Linked views"} · trend`,
				tooltip: (e) => /* @__PURE__ */ f(u, { children: [
					e.datum.category.label,
					" · ",
					e.datum.label,
					" · ",
					r(e.datum.value)
				] }),
				draw: (n, r, i) => {
					for (let a of e) {
						let e = h(a.color), o = t.map((e, t) => [r(e), i(a.values[t] ?? 0)]);
						o.length > 1 && n.polyline(o, e, { id: a.id }), o.forEach(([r, i], o) => {
							n.dot(r, i, e, {
								size: 1,
								id: a.id,
								white: .3
							}), n.hitPoint(a.id, {
								category: a,
								label: t[o] ?? "",
								value: a.values[o] ?? 0
							}, r, i, 9);
						});
					}
				}
			})]
		}), /* @__PURE__ */ d("ul", {
			className: "dl-legend",
			style: {
				display: "grid",
				gridTemplateColumns: `repeat(${Math.min(3, Math.max(1, e.length))}, minmax(0, 1fr))`,
				marginTop: 4
			},
			children: e.map((e) => /* @__PURE__ */ f("li", {
				className: `dl-legend__item${a === e.id ? " is-focus" : ""}${a !== null && a !== e.id ? " is-dimmed" : ""}`,
				onPointerEnter: () => o(e.id),
				onPointerLeave: () => o(null),
				style: { cursor: "default" },
				children: [/* @__PURE__ */ d("span", {
					className: "dl-legend__swatch",
					style: { background: h(e.color) },
					"aria-hidden": !0
				}), /* @__PURE__ */ d("span", {
					className: "dl-legend__label",
					children: e.label
				})]
			}, e.id))
		})]
	});
}
var ni = (e, t = 0, n = 1) => e < t ? t : e > n ? n : e, ri = (e, t, n) => e < t ? t : e > n ? n : e, ii = "var(--dl-mono)", ai = {
	position: "absolute",
	display: "inline-flex",
	alignItems: "baseline",
	gap: 4,
	whiteSpace: "nowrap",
	padding: "2px 6px",
	borderRadius: 6,
	background: "var(--dl-inset)",
	boxShadow: "inset 0 0 0 1px var(--dl-edge)",
	color: "var(--dl-text-2)",
	fontFamily: ii,
	fontSize: 10.5,
	lineHeight: 1.4
}, oi = {
	position: "absolute",
	inset: 0,
	pointerEvents: "none"
};
function si(e, t) {
	let n = e.map((e, t) => ({
		y: e,
		i: t
	})).sort((e, t) => e.y - t.y), r = e.slice(), i = -Infinity;
	for (let e of n) {
		let n = Math.max(e.y, i + t);
		r[e.i] = n, i = n;
	}
	let a = n[n.length - 1], o = a ? Math.max(0, (r[a.i] ?? 0) - .94) : 0;
	if (o > 0) for (let e of n) r[e.i] = (r[e.i] ?? 0) - o;
	return r.map((e) => ri(e, .06, .94));
}
function ci(e, t, n, r, i, a) {
	let o = (i - n) * e, s = (a - r) * t, c = Math.hypot(o, s);
	if (c < 3) return null;
	let l = Math.atan2(s, o) + Math.PI, u = Math.min(11, c * .45);
	return [-.5, .5].map((n) => ({
		x: i + Math.cos(l + n) * u / e,
		y: a + Math.sin(l + n) * u / t
	}));
}
function li({ data: e, labels: t = ["Before", "After"], height: n = 300, format: r = q, tooltip: i, "aria-label": a }) {
	let [s, c] = t, l = o(() => e.flatMap((e) => [e.before, e.after]), [e]), [p, m] = o(() => J(l, .12), [l]), g = (e) => m === p ? .5 : 1 - (e - p) / (m - p), _ = o(() => {
		let t = e.map((e) => ({
			before: g(e.before),
			after: g(e.after)
		}));
		return {
			before: si(t.map((e) => e.before), .08),
			after: si(t.map((e) => e.after), .08)
		};
	}, [
		e,
		p,
		m
	]), v = (e) => {
		let t = e.after - e.before;
		return h(Math.abs(t) < .5 ? "slate" : t > 0 ? "green" : "red");
	};
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			type: "band",
			domain: [s, c],
			padding: .6
		},
		y: {
			min: p,
			max: m,
			format: r
		},
		sweep: "x",
		"aria-label": a,
		tooltip: (e) => {
			let t = e.datum;
			if (i) return i(t);
			let n = t.after - t.before;
			return /* @__PURE__ */ f(u, { children: [
				t.label,
				" · ",
				r(t.before),
				" → ",
				r(t.after),
				" (",
				n >= 0 ? "+" : "−",
				r(Math.abs(n)),
				")"
			] });
		},
		overlay: /* @__PURE__ */ f("div", {
			style: oi,
			children: [e.map((e, t) => /* @__PURE__ */ d("span", {
				style: {
					...ai,
					left: "calc(25% - 10px)",
					top: `${(_.before[t] ?? 0) * 100}%`,
					transform: "translate(-100%, -50%)"
				},
				children: r(e.before)
			}, `b${e.id}`)), e.map((e, t) => {
				let n = v(e), i = e.after - e.before;
				return /* @__PURE__ */ f("span", {
					style: {
						...ai,
						left: "calc(75% + 10px)",
						top: `${(_.after[t] ?? 0) * 100}%`,
						transform: "translate(0, -50%)"
					},
					children: [/* @__PURE__ */ d("span", {
						style: { color: n },
						children: i >= 0 ? "▲" : "▼"
					}), r(e.after)]
				}, `a${e.id}`);
			})]
		}),
		draw: (t) => {
			for (let n = 0; n < e.length; n++) {
				let r = e[n], i = v(r), a = g(r.before), o = g(r.after), s = _.before[n] ?? a, c = _.after[n] ?? o;
				Math.abs(s - a) > .006 && t.line(.25, a, .222, s, h("slate"), {
					alpha: .4,
					dash: 2
				}), Math.abs(c - o) > .006 && t.line(.75, o, .778, c, h("slate"), {
					alpha: .4,
					dash: 2
				}), t.line(.25, a, .75, o, i, {
					alpha: .45,
					id: r.id
				}), t.dot(.25, a, i, {
					size: 2,
					alpha: .9,
					id: r.id
				}), t.dot(.75, o, i, {
					size: 2,
					alpha: 1,
					id: r.id
				}), t.hitPoint(r.id, r, .25, a, 16), t.hitPoint(r.id, r, .75, o, 16);
			}
		}
	});
}
function ui({ data: e, height: t = 300, color: n = "blue", xLabel: r, yLabel: i, formatX: a = q, formatY: s = q, legend: c = !1, tooltip: l, "aria-label": p }) {
	let m = o(() => e.flatMap((e) => [e.x0, e.x1]), [e]), g = o(() => e.flatMap((e) => [e.y0, e.y1]), [e]), [_, v] = o(() => J(m, .15), [m]), [y, b] = o(() => J(g, .18), [g]), x = (e) => v === _ ? .5 : (e - _) / (v - _), S = (e) => b === y ? .5 : 1 - (e - y) / (b - y);
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			min: _,
			max: v,
			format: a,
			label: r
		},
		y: {
			min: y,
			max: b,
			format: s,
			label: i
		},
		sweep: "x",
		legend: c ? e.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color ?? n
		})) : void 0,
		"aria-label": p,
		tooltip: (e) => {
			let t = e.datum;
			return l ? l(t) : /* @__PURE__ */ f(u, { children: [
				t.label,
				" · ",
				a(t.x0),
				", ",
				s(t.y0),
				" → ",
				a(t.x1),
				", ",
				s(t.y1)
			] });
		},
		draw: (t) => {
			for (let r of e) {
				let e = h(r.color ?? n), i = x(r.x0), a = S(r.y0), o = x(r.x1), s = S(r.y1);
				t.line(i, a, o, s, e, {
					alpha: .7,
					id: r.id
				});
				let c = ci(t.W, t.H, i, a, o, s);
				if (c) for (let n of c) t.line(o, s, n.x, n.y, e, {
					alpha: .95,
					id: r.id
				});
				t.dot(i, a, e, {
					size: 1,
					alpha: .7,
					ring: h("slate"),
					id: r.id
				}), t.dot(o, s, e, {
					size: 3,
					alpha: 1,
					id: r.id
				}), t.hitPoint(r.id, r, i, a, 9), t.hitPoint(r.id, r, o, s, 13);
			}
		}
	});
}
function di({ data: e, threshold: t, band: n, height: r = 280, color: i = "blue", thresholdColor: a = "yellow", thresholdLabel: s = `Threshold ${q(t)}`, bandLabel: c, formatX: l = q, formatY: p = q, xLabel: m, tooltip: g, "aria-label": _ }) {
	let v = o(() => e.map((e) => e.x), [e]), y = o(() => e.map((e) => e.y), [e]), [b, x] = o(() => J(v, 0), [v]), S = n ? [
		...y,
		n[0],
		n[1]
	] : y, [C, w] = o(() => J(S.length ? S : [0, 1], .1), [S]), T = (e) => x === b ? .5 : (e - b) / (x - b), E = (e) => w === C ? .5 : 1 - (e - C) / (w - C), D = h(a), O = h(i);
	return /* @__PURE__ */ d(Y, {
		height: r,
		x: {
			min: b,
			max: x,
			format: l,
			label: m
		},
		y: {
			min: C,
			max: w,
			format: p
		},
		sweep: "x",
		"aria-label": _,
		tooltip: (e) => {
			let n = e.datum;
			if (g) return g(n);
			let r = n.y > t;
			return /* @__PURE__ */ f(u, { children: [
				l(n.x),
				" · ",
				p(n.y),
				" ",
				r ? "· above threshold" : ""
			] });
		},
		overlay: /* @__PURE__ */ f("div", {
			style: oi,
			children: [n && c && /* @__PURE__ */ d("span", {
				style: {
					...ai,
					right: 8,
					top: `calc(${E(n[1]) * 100}% + 3px)`,
					color: h("teal")
				},
				children: c
			}), /* @__PURE__ */ d("span", {
				style: {
					...ai,
					right: 8,
					top: `calc(${E(t) * 100}% - 3px)`,
					transform: "translateY(-100%)",
					color: D
				},
				children: s
			})]
		}),
		draw: (r) => {
			n && r.rect(0, E(n[1]), 1, E(n[0]), h("teal"), {
				mode: "texture",
				alpha: .5,
				density: .35
			});
			let i = e.map((e) => [T(e.x), E(e.y)]);
			r.polyline(i, O, {
				alpha: .85,
				id: "series"
			}), r.line(0, E(t), 1, E(t), D, {
				alpha: .9,
				dash: 2
			});
			for (let n of e) {
				let e = n.y > t, i = e ? h("red") : O;
				r.dot(T(n.x), E(n.y), i, {
					size: e ? 2 : 1,
					alpha: e ? 1 : .7,
					id: "series"
				}), r.hitPoint("series", n, T(n.x), E(n.y), 10);
			}
		}
	});
}
function fi({ data: e, count: t = 3, height: n = 280, color: r = "teal", formatX: i = q, formatY: a = q, xLabel: s, tooltip: c, "aria-label": l }) {
	let p = o(() => e.map((e) => e.x), [e]), m = o(() => e.map((e) => e.y), [e]), [g, _] = o(() => J(p, 0), [p]), [v, y] = o(() => J(m, .15), [m]), b = (e) => _ === g ? .5 : (e - g) / (_ - g), x = (e) => y === v ? .5 : 1 - (e - v) / (y - v), S = o(() => {
		let n = [];
		for (let t = 1; t < e.length - 1; t++) {
			let r = e[t - 1], i = e[t], a = e[t + 1];
			i.y > r.y && i.y >= a.y && n.push({
				i: t,
				y: i.y
			});
		}
		return n.sort((e, t) => t.y - e.y).slice(0, Math.max(0, t)).sort((e, t) => e.i - t.i).map((e) => e.i);
	}, [e, t]), C = o(() => S.map((t) => {
		let n = e[t], r = b(n.x), i = x(n.y), a = r < .32 ? "right" : r > .68 ? "left" : "centre", o = i > .22;
		return {
			d: n,
			px: r,
			py: i,
			ax: ri(r + (a === "right" ? .04 : a === "left" ? -.04 : 0), .02, .98),
			ay: ri(i + (o ? -.14 : .14), .05, .95),
			above: o,
			transform: `translate(${a === "right" ? "0%" : a === "left" ? "-100%" : "-50%"}, ${o ? "-100%" : "0"})`
		};
	}), [
		S,
		e,
		g,
		_,
		v,
		y
	]), w = h(r);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: g,
			max: _,
			format: i,
			label: s
		},
		y: {
			min: v,
			max: y,
			format: a
		},
		sweep: "x",
		"aria-label": l,
		tooltip: (e) => c ? c(e.datum) : /* @__PURE__ */ f(u, { children: [
			i(e.datum.x),
			" · ",
			a(e.datum.y)
		] }),
		overlay: /* @__PURE__ */ d("div", {
			style: oi,
			children: C.map((e, t) => /* @__PURE__ */ f("span", {
				style: {
					...ai,
					left: `${e.ax * 100}%`,
					top: `${e.ay * 100}%`,
					transform: e.transform,
					color: "var(--dl-text-1)",
					background: "var(--dl-raised)",
					boxShadow: "inset 0 0 0 1px var(--dl-edge-strong)"
				},
				children: [
					/* @__PURE__ */ d("span", { style: {
						width: 5,
						height: 5,
						borderRadius: 999,
						background: w
					} }),
					a(e.d.y),
					" · ",
					i(e.d.x)
				]
			}, `co${t}`))
		}),
		draw: (t) => {
			let n = e.map((e) => [b(e.x), x(e.y)]);
			t.polyline(n, w, {
				alpha: .75,
				id: "series"
			});
			for (let n of e) t.dot(b(n.x), x(n.y), w, {
				size: 1,
				alpha: .45,
				id: "series"
			});
			for (let e of C) t.line(e.px, e.py, e.ax, e.ay, h("slate"), {
				alpha: .6,
				dash: 2
			}), t.dot(e.px, e.py, w, {
				size: 3,
				alpha: 1,
				ring: h("slate"),
				id: "series"
			});
			for (let n of e) t.hitPoint("series", n, b(n.x), x(n.y), 9);
		}
	});
}
function pi({ data: e, at: t, title: n = "Pinned detail", notes: r, height: i = 280, color: a = "violet", formatX: s = q, formatY: c = q, xLabel: l, tooltip: p, "aria-label": m }) {
	let g = o(() => e.map((e) => e.x), [e]), _ = o(() => e.map((e) => e.y), [e]), [v, y] = o(() => J(g, 0), [g]), [b, x] = o(() => J(_, .2), [_]), S = (e) => y === v ? .5 : (e - v) / (y - v), C = (e) => x === b ? .5 : 1 - (e - b) / (x - b), w = h(a), T = o(() => {
		if (t !== void 0) return ri(t, 0, e.length - 1);
		let n = 0;
		for (let t = 1; t < e.length; t++) (e[t]?.y ?? -Infinity) > (e[n]?.y ?? -Infinity) && (n = t);
		return n;
	}, [t, e]), E = e[T];
	if (!E) return null;
	let D = S(E.x), O = C(E.y), k = e[T - 1], A = k ? E.y - k.y : 0, j = ri(O - .34, .03, .56), M = D > .52 ? "left" : "right", N = ri(D + (M === "left" ? -.12 : .12), .03, .97), P = j + .1;
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: {
			min: v,
			max: y,
			format: s,
			label: l
		},
		y: {
			min: b,
			max: x,
			format: c
		},
		sweep: "x",
		"aria-label": m,
		tooltip: (e) => p ? p(e.datum) : /* @__PURE__ */ f(u, { children: [
			s(e.datum.x),
			" · ",
			c(e.datum.y)
		] }),
		overlay: /* @__PURE__ */ d("div", {
			style: oi,
			children: /* @__PURE__ */ f("div", {
				style: {
					position: "absolute",
					top: `${j * 100}%`,
					...M === "left" ? { right: `calc(${(1 - D) * 100}% + 12px)` } : { left: `calc(${D * 100}% + 12px)` },
					width: 176,
					padding: "10px 12px",
					borderRadius: "var(--dl-radius-md)",
					background: "var(--dl-raised)",
					boxShadow: "inset 0 0 0 1px var(--dl-edge-strong), 0 16px 36px -18px rgba(0, 0, 0, 0.85)",
					fontFamily: "var(--dl-font)",
					color: "var(--dl-text-2)"
				},
				children: [
					/* @__PURE__ */ f("div", {
						style: {
							display: "flex",
							alignItems: "center",
							justifyContent: "space-between",
							gap: 8
						},
						children: [/* @__PURE__ */ d("span", {
							style: {
								fontSize: 10.5,
								letterSpacing: "0.09em",
								textTransform: "uppercase",
								color: "var(--dl-text-3)"
							},
							children: n
						}), /* @__PURE__ */ d("span", { style: {
							flex: "none",
							width: 6,
							height: 6,
							borderRadius: 999,
							background: w,
							boxShadow: `0 0 8px ${w}`
						} })]
					}),
					/* @__PURE__ */ d("div", {
						style: {
							marginTop: 2,
							color: "var(--dl-text-1)",
							fontSize: 22,
							fontWeight: 600,
							letterSpacing: "-0.02em"
						},
						children: c(E.y)
					}),
					/* @__PURE__ */ f("div", {
						style: {
							fontSize: 11.5,
							color: "var(--dl-text-3)"
						},
						children: [
							/* @__PURE__ */ f("span", {
								style: { color: h(A >= 0 ? "green" : "red") },
								children: [
									A >= 0 ? "▲" : "▼",
									" ",
									c(Math.abs(A))
								]
							}),
							" ",
							"vs previous"
						]
					}),
					/* @__PURE__ */ d("div", {
						style: {
							marginTop: 6,
							paddingTop: 5,
							borderTop: "1px solid var(--dl-edge)",
							fontFamily: ii,
							fontSize: 10.5,
							color: "var(--dl-text-3)"
						},
						children: s(E.x)
					}),
					r?.map((e) => /* @__PURE__ */ f("div", {
						style: {
							display: "flex",
							justifyContent: "space-between",
							gap: 8,
							marginTop: 5,
							paddingTop: 5,
							borderTop: "1px solid var(--dl-edge)",
							fontSize: 11.5
						},
						children: [/* @__PURE__ */ d("span", {
							style: { color: "var(--dl-text-3)" },
							children: e.label
						}), /* @__PURE__ */ d("span", {
							style: {
								color: "var(--dl-text-2)",
								fontFamily: ii
							},
							children: e.value
						})]
					}, e.label))
				]
			})
		}),
		draw: (t) => {
			let n = e.map((e) => [S(e.x), C(e.y)]);
			t.area(n, 1, w, {
				mode: "texture",
				alpha: .35,
				density: .3,
				id: "series"
			}), t.polyline(n, w, {
				alpha: .9,
				id: "series"
			}), t.line(D, O, N, P, h("slate"), {
				alpha: .7,
				dash: 2
			}), t.dot(D, O, w, {
				size: 3,
				alpha: 1,
				ring: h("slate"),
				id: "series"
			});
			for (let n of e) t.hitPoint("series", n, S(n.x), C(n.y), 9);
		}
	});
}
// src/lib/charts/interactive.tsx
var $ = (e, t, n) => e < t ? t : e > n ? n : e, mi = (e) => $(e, 0, 1), hi = {
	display: "block",
	marginBottom: 2,
	color: "var(--dl-text-3)",
	fontSize: 10.5,
	letterSpacing: "0.08em",
	textTransform: "uppercase"
}, gi = {
	position: "absolute",
	inset: 0,
	pointerEvents: "auto"
}, _i = {
	position: "absolute",
	top: 4,
	right: 4,
	display: "flex",
	flexDirection: "column",
	alignItems: "flex-end",
	gap: 1,
	padding: "4px 7px",
	borderRadius: 6,
	background: "var(--dl-inset)",
	boxShadow: "inset 0 0 0 1px var(--dl-edge)",
	color: "var(--dl-text-2)",
	fontFamily: "var(--dl-mono)",
	fontSize: 10.5,
	pointerEvents: "none"
}, vi = {
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
	gap: 10,
	marginTop: 8,
	color: "var(--dl-text-3)",
	fontSize: 11.5
};
function yi({ data: e, height: t = 170, color: n = "blue", compareColor: r = "slate", "aria-label": i }) {
	let a = o(() => e.map((e) => e.label), [e]), s = o(() => Math.max(1e-9, ...e.map((e) => e.value)) * 1.12, [e]), c = h(n), l = h(r), p = (n, r) => /* @__PURE__ */ f("div", {
		style: { minWidth: 0 },
		children: [/* @__PURE__ */ d("span", {
			style: hi,
			children: r
		}), /* @__PURE__ */ d(Y, {
			height: t,
			x: {
				type: "band",
				domain: a,
				padding: .4,
				hideTicks: !0
			},
			y: {
				min: 0,
				max: s,
				hideTicks: !0
			},
			margin: {
				top: 8,
				right: 6,
				bottom: 8,
				left: 6
			},
			sweep: "y",
			"aria-label": `${r} focus`,
			tooltip: (e) => /* @__PURE__ */ f(u, { children: [
				e.datum.label,
				" · ",
				e.datum.value
			] }),
			draw: (t, r, i) => {
				let a = t.hover?.datum;
				if (n === "column" && a) {
					let e = r.start(a.label) - r.bandwidth * .22, n = e + r.bandwidth * 1.44;
					t.rect(e, 0, n, 1, l, { alpha: .16 }), t.line(e, 0, e, 1, l, { alpha: .35 }), t.line(n, 0, n, 1, l, { alpha: .35 });
				}
				let o = e.map((e) => [r(e.label), i(e.value)]);
				t.polyline(o, c, {
					alpha: n === "dim" && a ? .4 : .85,
					id: "series"
				});
				for (let o of e) {
					let e = a === o, s = n === "dim" && a !== void 0 && !e;
					t.dot(r(o.label), i(o.value), c, {
						size: e ? 3 : 2,
						alpha: s ? .22 : 1,
						ring: n === "ring" && e ? l : void 0,
						id: "series"
					}), t.hitPoint("series", o, r(o.label), i(o.value), 12);
				}
				n === "dim" && a && t.dot(r(a.label), i(a.value), c, {
					size: 3,
					alpha: 1,
					ring: l,
					id: "series"
				});
			}
		})]
	}, n);
	return /* @__PURE__ */ f("div", {
		role: "group",
		"aria-label": i,
		style: {
			display: "grid",
			gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
			gap: 10
		},
		children: [
			p("ring", "Ring"),
			p("column", "Column"),
			p("dim", "Dim others")
		]
	});
}
function bi({ data: e, height: t = 280, color: n = "teal", crosshairColor: r = "slate", formatX: i = q, formatY: a = q, xLabel: s, tooltip: l, "aria-label": p }) {
	let [m, g] = c(null), _ = o(() => e.map((e) => e.x), [e]), v = o(() => e.map((e) => e.y), [e]), [y, b] = o(() => J(_, 0), [_]), [x, S] = o(() => J(v, .12), [v]), C = (e) => b === y ? .5 : (e - y) / (b - y), w = (e) => S === x ? .5 : 1 - (e - x) / (S - x), T = o(() => {
		if (!m) return null;
		let t = e[0] ?? null, n = Infinity;
		for (let r of e) {
			let e = Math.abs(C(r.x) - m.fx);
			e < n && (n = e, t = r);
		}
		return t;
	}, [
		m,
		e,
		y,
		b
	]), E = h(n), D = h(r);
	return /* @__PURE__ */ d(Y, {
		height: t,
		x: {
			min: y,
			max: b,
			format: i,
			label: s
		},
		y: {
			min: x,
			max: S,
			format: a
		},
		sweep: "x",
		"aria-label": p,
		tooltip: (e) => l ? l(e.datum) : /* @__PURE__ */ f(u, { children: [
			i(e.datum.x),
			" · ",
			a(e.datum.y)
		] }),
		overlay: /* @__PURE__ */ f(u, { children: [/* @__PURE__ */ d("div", {
			style: {
				...gi,
				cursor: "crosshair"
			},
			onPointerMove: (e) => {
				let t = e.currentTarget.getBoundingClientRect();
				g({
					fx: mi((e.clientX - t.left) / Math.max(1, t.width)),
					fy: mi((e.clientY - t.top) / Math.max(1, t.height))
				});
			},
			onPointerLeave: () => g(null)
		}), /* @__PURE__ */ d("div", {
			style: _i,
			children: T ? /* @__PURE__ */ f(u, { children: [
				/* @__PURE__ */ d("span", {
					style: {
						color: "var(--dl-text-4)",
						fontSize: 9.5,
						letterSpacing: "0.08em",
						textTransform: "uppercase"
					},
					children: "nearest"
				}),
				/* @__PURE__ */ d("span", {
					style: { color: "var(--dl-text-1)" },
					children: a(T.y)
				}),
				/* @__PURE__ */ d("span", { children: i(T.x) })
			] }) : /* @__PURE__ */ d("span", {
				style: { color: "var(--dl-text-4)" },
				children: "move across the plot"
			})
		})] }),
		draw: (t) => {
			let n = e.map((e) => [C(e.x), w(e.y)]);
			t.polyline(n, E, {
				alpha: .8,
				id: "series"
			});
			for (let n of e) t.dot(C(n.x), w(n.y), E, {
				size: 1,
				alpha: .5,
				id: "series"
			}), t.hitPoint("series", n, C(n.x), w(n.y), 10);
			m && (t.line(m.fx, 0, m.fx, 1, D, {
				alpha: .6,
				dash: 2
			}), t.line(0, m.fy, 1, m.fy, D, {
				alpha: .6,
				dash: 2
			}), T && t.dot(C(T.x), w(T.y), E, {
				size: 3,
				alpha: 1,
				ring: D
			}));
		}
	});
}
function xi({ data: e, height: t = 240, color: n = "orange", format: r = q, details: i, tooltip: a, "aria-label": s }) {
	let [l, u] = c(null), p = o(() => e.map((e) => e.label), [e]), m = o(() => Math.max(1e-9, ...e.map((e) => e.value)) * 1.1, [e]), g = h(n), _ = l === null ? null : e[l] ?? null;
	return /* @__PURE__ */ f("div", { children: [/* @__PURE__ */ d(Y, {
		height: t,
		x: {
			type: "band",
			domain: p,
			padding: .35
		},
		y: {
			min: 0,
			max: m,
			format: r
		},
		sweep: "y",
		"aria-label": s,
		tooltip: (e) => a ? a(e.datum) : `${e.datum.label} · ${r(e.datum.value)}`,
		overlay: /* @__PURE__ */ d("div", {
			style: {
				...gi,
				cursor: "pointer"
			},
			onPointerDown: (t) => {
				let n = t.currentTarget.getBoundingClientRect(), r = $(Math.floor((t.clientX - n.left) / Math.max(1, n.width) * e.length), 0, e.length - 1);
				u((e) => e === r ? null : r);
			}
		}),
		draw: (t, n, r) => {
			for (let i = 0; i < e.length; i++) {
				let a = e[i], o = n.start(a.label), s = o + n.bandwidth;
				l === i && t.rect(o - n.bandwidth * .12, 0, s + n.bandwidth * .12, 1, h("slate"), { alpha: .1 }), t.rect(o, r(a.value), s, 1, g, { id: a.label }), t.line(o, r(a.value), s, r(a.value), g, {
					alpha: 1,
					white: .55,
					id: a.label
				}), l === i && t.dot((o + s) / 2, r(a.value), g, {
					size: 3,
					alpha: 1,
					ring: h("slate")
				}), t.hitRect(a.label, a, o, r(a.value), s, 1);
			}
		}
	}), _ ? /* @__PURE__ */ f("div", {
		"aria-live": "polite",
		style: {
			display: "flex",
			alignItems: "flex-start",
			gap: 14,
			marginTop: 10,
			padding: "10px 12px",
			borderRadius: "var(--dl-radius-md)",
			background: "var(--dl-inset)",
			boxShadow: "inset 0 0 0 1px var(--dl-edge)"
		},
		children: [/* @__PURE__ */ f("div", {
			style: {
				flex: 1,
				minWidth: 0
			},
			children: [
				/* @__PURE__ */ f("div", {
					style: {
						display: "flex",
						alignItems: "baseline",
						gap: 8
					},
					children: [/* @__PURE__ */ d("span", {
						style: {
							color: "var(--dl-text-1)",
							fontSize: 13,
							fontWeight: 600
						},
						children: _.label
					}), /* @__PURE__ */ d("span", {
						style: {
							color: g,
							fontFamily: "var(--dl-mono)",
							fontSize: 12
						},
						children: "pinned"
					})]
				}),
				/* @__PURE__ */ d("div", {
					style: {
						marginTop: 2,
						color: "var(--dl-text-2)",
						fontFamily: "var(--dl-mono)",
						fontSize: 20
					},
					children: r(_.value)
				}),
				/* @__PURE__ */ d("div", {
					style: {
						marginTop: 4,
						color: "var(--dl-text-3)",
						fontSize: 11.5
					},
					children: i ? i(_) : "Click another bar to switch the detail, or close this panel."
				})
			]
		}), /* @__PURE__ */ d(Je, {
			size: "sm",
			variant: "ghost",
			onClick: () => u(null),
			children: "Close"
		})]
	}) : null] });
}
var Si = [
	"blue",
	"teal",
	"violet",
	"orange",
	"green",
	"pink"
];
function Ci({ lanes: e, min: t = 0, max: n = 24, ticks: r = [
	0,
	4,
	8,
	12,
	16,
	20,
	24
], height: i = 260, width: a = 1400, formatTime: s = (e) => `${String(Math.floor(e)).padStart(2, "0")}:${String(Math.round((e - Math.floor(e)) * 60)).padStart(2, "0")}`, tooltip: c, "aria-label": l }) {
	let p = o(() => e.map((e) => e.label), [e]), m = o(() => r.filter((e) => e >= t && e <= n), [
		r,
		t,
		n
	]);
	return /* @__PURE__ */ d("div", {
		style: {
			overflowX: "auto",
			overflowY: "hidden",
			maxWidth: "100%"
		},
		tabIndex: 0,
		role: "group",
		"aria-label": "Schedule timeline, scrolls horizontally",
		children: /* @__PURE__ */ d("div", {
			style: { minWidth: a },
			children: /* @__PURE__ */ d(Y, {
				height: i,
				x: {
					min: t,
					max: n,
					ticks: m,
					format: s
				},
				y: {
					type: "band",
					domain: p,
					padding: .2
				},
				sweep: "x",
				"aria-label": l,
				tooltip: (e) => c ? c(e.datum.task, e.datum.lane) : /* @__PURE__ */ f(u, { children: [
					e.datum.lane.label,
					" · ",
					e.datum.task.label,
					" · ",
					s(e.datum.task.start),
					"–",
					s(e.datum.task.end)
				] }),
				draw: (t, n, r) => {
					for (let i = 0; i < e.length; i++) {
						let a = e[i], o = r.start(a.label), s = o + r.bandwidth * .22, c = s + r.bandwidth * .56;
						t.line(0, o, 1, o, h("slate"), { alpha: .12 });
						for (let e = 0; e < a.tasks.length; e++) {
							let r = a.tasks[e], o = h(r.color ?? Si[i % Si.length]), l = n(r.start), u = n(r.end);
							t.rect(l, s, u, c, o, {
								id: r.id,
								mode: "texture",
								density: .5
							}), t.line(l, s, u, s, o, {
								alpha: 1,
								white: .4,
								id: r.id
							}), t.hitRect(r.id, {
								task: r,
								lane: a
							}, l, s, u, c);
						}
					}
				}
			})
		})
	});
}
function wi({ data: e, domain: t, initialWindow: n, height: i = 260, color: a = "blue", formatX: l = q, formatY: p = q, xLabel: m, tooltip: g, "aria-label": _ }) {
	let v = o(() => e.map((e) => e.x), [e]), y = o(() => e.map((e) => e.y), [e]), [b, x] = o(() => J(v, 0), [v]), [S, C] = o(() => J(y, .12), [y]), w = t?.[0] ?? b, T = t?.[1] ?? x, [E, D] = c(() => n ? [$(n[0], w, T), $(n[1], w, T)] : [w, T]), [O, k] = c(!1), A = s(null), j = s(E), M = s(null);
	r(() => {
		j.current = E;
	}, [E]), r(() => {
		let e = A.current;
		if (!e) return;
		let t = (t) => {
			if (t.deltaY === 0) return;
			t.preventDefault();
			let [n, r] = j.current, i = r - n, a = T - w;
			if (!(i > 0) || !(a > 0)) return;
			let o = e.getBoundingClientRect(), s = n + i * mi((t.clientX - o.left) / Math.max(1, o.width)), c = $(i * Math.exp(t.deltaY * .0015), a / 60, a), l = s - (s - n) * (c / i), u = l + c;
			l < w && (l = w, u = w + c), u > T && (u = T, l = T - c), D([l, u]);
		};
		return e.addEventListener("wheel", t, { passive: !1 }), () => e.removeEventListener("wheel", t);
	}, [w, T]);
	let N = o(() => {
		let [t, n] = E;
		if (!e.length) return e;
		let r = e.findIndex((e) => e.x >= t);
		r < 0 && (r = e.length - 1), r = Math.max(0, r - 1);
		let i = e.findIndex((e) => e.x > n);
		return i = i < 0 ? e.length - 1 : Math.min(e.length - 1, i + 1), i < r && (i = r), e.slice(r, i + 1);
	}, [e, E]), P = h(a), F = (e) => E[1] === E[0] ? .5 : (e - E[0]) / (E[1] - E[0]), I = (e) => C === S ? .5 : 1 - (e - S) / (C - S), L = (e) => {
		if (e.button !== 0) return;
		let t = e.currentTarget.getBoundingClientRect();
		M.current = {
			x: e.clientX,
			win: E,
			width: Math.max(1, t.width)
		}, e.currentTarget.setPointerCapture(e.pointerId), k(!0);
	}, R = (e) => {
		let t = M.current;
		if (!t) return;
		let n = t.win[1] - t.win[0], r = (e.clientX - t.x) / t.width * n, i = $(t.win[0] - r, w, T - n);
		D([i, i + n]);
	}, z = (e) => {
		M.current && (M.current = null, k(!1), e.currentTarget.hasPointerCapture(e.pointerId) && e.currentTarget.releasePointerCapture(e.pointerId));
	};
	return /* @__PURE__ */ f("div", { children: [/* @__PURE__ */ d("div", {
		ref: A,
		onPointerDown: L,
		onPointerMove: R,
		onPointerUp: z,
		onPointerCancel: z,
		style: {
			cursor: O ? "grabbing" : "grab",
			touchAction: "pan-y",
			userSelect: "none"
		},
		children: /* @__PURE__ */ d(Y, {
			height: i,
			x: {
				min: E[0],
				max: E[1],
				format: l,
				label: m
			},
			y: {
				min: S,
				max: C,
				format: p
			},
			sweep: "x",
			"aria-label": _,
			tooltip: (e) => g ? g(e.datum) : /* @__PURE__ */ f(u, { children: [
				l(e.datum.x),
				" · ",
				p(e.datum.y)
			] }),
			draw: (e) => {
				if (!N.length) return;
				let t = N.map((e) => [F(e.x), I(e.y)]);
				e.polyline(t, P, {
					alpha: .85,
					id: "series"
				});
				for (let t of N) t.x < E[0] || t.x > E[1] || (e.dot(F(t.x), I(t.y), P, {
					size: 1,
					alpha: .55,
					id: "series"
				}), e.hitPoint("series", t, F(t.x), I(t.y), 8));
			}
		})
	}), /* @__PURE__ */ f("div", {
		style: vi,
		children: [/* @__PURE__ */ f("span", {
			style: { fontFamily: "var(--dl-mono)" },
			children: [
				l(E[0]),
				" – ",
				l(E[1])
			]
		}), /* @__PURE__ */ f("span", {
			style: {
				display: "flex",
				alignItems: "center",
				gap: 8
			},
			children: [/* @__PURE__ */ d("span", { children: O ? "panning" : "wheel to zoom · drag to pan" }), /* @__PURE__ */ d(Je, {
				size: "sm",
				variant: "soft",
				onClick: () => D([w, T]),
				children: "Reset"
			})]
		})]
	})] });
}
function Ti({ data: e, initial: t, height: n = 260, color: r = "blue", formatX: i = q, formatY: a = q, spanLabel: l, onChange: p, tooltip: m, "aria-label": g }) {
	let _ = o(() => e.map((e) => e.x), [e]), v = o(() => e.map((e) => e.y), [e]), [y, b] = o(() => J(_, 0), [_]), [x, S] = o(() => J(v, .12), [v]), C = b - y || 1, w = C * .04, [T, E] = c(() => {
		let e = $(t?.[0] ?? y + C * .2, y, b - w);
		return [e, $(t?.[1] ?? y + C * .6, e + w, b)];
	}), [D, O] = c(null), k = s(null), A = (e) => b === y ? .5 : (e - y) / (b - y), j = (e) => S === x ? .5 : 1 - (e - x) / (S - x), M = (e) => y + mi(e) * C, [N, P] = T, F = h(r), I = (e) => {
		E(e), p?.(e[0], e[1]);
	}, L = (e) => {
		let t = e.currentTarget.getBoundingClientRect(), n = (e.clientX - t.left) / Math.max(1, t.width), r = Math.abs(n - A(N)) <= Math.abs(n - A(P)) ? "start" : "end";
		k.current = r, O(r), e.currentTarget.setPointerCapture(e.pointerId);
	}, R = (e) => {
		let t = k.current;
		if (!t) return;
		let n = e.currentTarget.getBoundingClientRect(), r = M((e.clientX - n.left) / Math.max(1, n.width));
		I(t === "start" ? [$(r, y, P - w), P] : [N, $(r, N + w, b)]);
	}, z = (e) => {
		k.current && (k.current = null, O(null), e.currentTarget.hasPointerCapture(e.pointerId) && e.currentTarget.releasePointerCapture(e.pointerId));
	}, B = P - N;
	return /* @__PURE__ */ f("div", { children: [/* @__PURE__ */ d(Y, {
		height: n,
		x: {
			min: y,
			max: b,
			format: i
		},
		y: {
			min: x,
			max: S,
			format: a
		},
		sweep: "x",
		"aria-label": g,
		tooltip: (e) => m ? m(e.datum) : /* @__PURE__ */ f(u, { children: [
			i(e.datum.x),
			" · ",
			a(e.datum.y)
		] }),
		overlay: /* @__PURE__ */ d("div", {
			style: {
				...gi,
				cursor: D ? "ew-resize" : "col-resize"
			},
			onPointerDown: L,
			onPointerMove: R,
			onPointerUp: z,
			onPointerCancel: z
		}),
		draw: (t) => {
			let n = A(N), r = A(P);
			t.rect(n, 0, r, 1, F, {
				mode: "texture",
				alpha: .22,
				density: .28
			});
			let i = e.map((e) => [A(e.x), j(e.y)]);
			t.polyline(i, F, {
				alpha: .7,
				id: "series"
			});
			for (let n of e) t.dot(A(n.x), j(n.y), F, {
				size: 1,
				alpha: .45,
				id: "series"
			}), t.hitPoint("series", n, A(n.x), j(n.y), 8);
			for (let e of [n, r]) t.line(e, 0, e, 1, F, {
				alpha: .8,
				dash: 2
			}), t.dot(e, .04, F, {
				size: 3,
				alpha: 1,
				ring: h("slate")
			}), t.line(e - .014, .015, e + .014, .015, F, {
				alpha: 1,
				white: .45
			});
		}
	}), /* @__PURE__ */ f("div", {
		style: vi,
		children: [/* @__PURE__ */ f("span", {
			style: {
				fontFamily: "var(--dl-mono)",
				color: "var(--dl-text-2)"
			},
			children: [
				i(N),
				" → ",
				i(P)
			]
		}), /* @__PURE__ */ f("span", {
			style: {
				display: "flex",
				gap: 10
			},
			children: [/* @__PURE__ */ d("span", { children: l ? l(B) : q(B) }), /* @__PURE__ */ d("span", {
				style: { color: D ? F : "var(--dl-text-4)" },
				children: D ? `dragging ${D}` : "drag a handle"
			})]
		})]
	})] });
}
// src/lib/charts/motion.tsx
function Ei(e) {
	let t = e >>> 0;
	return () => {
		t = t + 1831565813 >>> 0;
		let e = t;
		return e = Math.imul(e ^ e >>> 15, e | 1), e ^= e + Math.imul(e ^ e >>> 7, e | 61), ((e ^ e >>> 14) >>> 0) / 4294967296;
	};
}
var Di = {
	position: "absolute",
	top: 4,
	right: 4,
	padding: "2px 6px",
	borderRadius: 6,
	background: "var(--dl-inset)",
	boxShadow: "inset 0 0 0 1px var(--dl-edge)",
	color: "var(--dl-text-3)",
	fontFamily: "var(--dl-mono)",
	fontSize: 10,
	pointerEvents: "none"
};
function Oi({ labels: e, series: t, height: n = 190, yMax: r, format: i = q, legend: a = !0, "aria-label": s }) {
	let c = o(() => r ?? Math.max(1e-9, ...t.flatMap((e) => e.values)) * 1.1, [r, t]);
	return /* @__PURE__ */ d(Y, {
		height: n,
		x: {
			type: "band",
			domain: e,
			padding: .35
		},
		y: {
			min: 0,
			max: c,
			format: i
		},
		sweep: "y",
		legend: a ? t.map((e) => ({
			id: e.id,
			label: e.label,
			color: e.color
		})) : void 0,
		"aria-label": s,
		tooltip: (e) => /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			e.datum.series.label,
			" · ",
			i(e.datum.value)
		] }),
		draw: (n, r, i) => {
			for (let a of t) {
				let t = h(a.color), o = a.values.map((t, n) => [r(e[n] ?? n), i(t)]);
				n.polyline(o, t, {
					alpha: .9,
					id: a.id,
					dash: a.dash
				});
				for (let o = 0; o < a.values.length; o++) {
					let s = a.values[o], c = e[o] ?? String(o);
					n.dot(r(c), i(s), t, {
						size: 1,
						alpha: .65,
						id: a.id
					}), n.hitPoint(a.id, {
						label: c,
						series: a,
						value: s
					}, r(c), i(s), 8);
				}
			}
		}
	});
}
function ki({ labels: e, seed: t = 7, interval: n = 2e3, height: i = 250, color: a = "teal", format: o = q, "aria-label": l }) {
	let p = M(), m = s(null);
	m.current ||= Ei(t);
	let g = (e) => Array.from({ length: e }, () => Math.round(18 + m.current() * 78)), [_, v] = c(() => g(e.length)), [y, b] = c(_), [x, S] = c(!1), C = s({
		from: [],
		start: -1,
		running: !1
	}), w = s(_), T = s(y);
	T.current = y, r(() => {
		let t = window.setInterval(() => v(g(e.length)), n);
		return () => window.clearInterval(t);
	}, [n, e.length]), r(() => {
		w.current !== _ && (w.current = _, C.current = {
			from: T.current,
			start: -1,
			running: !0
		}, S(!0));
	}, [_]), N((e) => {
		let t = C.current;
		if (!t.running) return;
		t.start < 0 && (t.start = e);
		let n = p ? 1 : Math.min(1, (e - t.start) / .9), r = P(n), i = t.from.map((e, t) => e + ((_[t] ?? e) - e) * r);
		T.current = i, b(i), n >= 1 && (t.running = !1, S(!1));
	}, x);
	let E = h(a);
	return /* @__PURE__ */ d(Y, {
		height: i,
		live: x,
		x: {
			type: "band",
			domain: e,
			padding: .3
		},
		y: {
			min: 0,
			max: 100,
			format: (e) => `${Math.round(e)}%`
		},
		sweep: "y",
		"aria-label": l,
		tooltip: (e) => /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			o(e.datum.value),
			" → ",
			o(e.datum.target)
		] }),
		overlay: /* @__PURE__ */ d("span", {
			style: Di,
			children: x ? "easing…" : `updates every ${n / 1e3}s`
		}),
		draw: (t, n, r) => {
			for (let i = 0; i < e.length; i++) {
				let a = e[i], o = y[i] ?? 0, s = _[i] ?? o, c = n.start(a), l = c + n.bandwidth;
				t.rect(c, r(o), l, 1, E, { id: a }), t.line(c, r(o), l, r(o), E, {
					alpha: 1,
					white: .55,
					id: a
				}), t.hitRect(a, {
					label: a,
					value: o,
					target: s
				}, c, r(o), l, 1);
			}
		}
	});
}
function Ai({ sweep: e, values: t, labels: n, replay: r = 0, height: i = 150, color: a = "blue", "aria-label": s }) {
	let c = o(() => n && n.length === t.length ? n : t.map((e, t) => String(t)), [n, t]), l = o(() => Math.max(1e-9, ...t) * 1.08, [t]), p = h(a);
	return /* @__PURE__ */ d(Y, {
		height: i,
		x: {
			type: "band",
			domain: c,
			hideTicks: !0,
			padding: .3
		},
		y: {
			min: 0,
			max: l,
			hideTicks: !0
		},
		margin: {
			top: 6,
			right: 6,
			bottom: 6,
			left: 6
		},
		sweep: e,
		"aria-label": s ?? `Bars revealed with a ${e} sweep`,
		tooltip: (e) => /* @__PURE__ */ f(u, { children: [
			e.datum.label,
			" · ",
			q(e.datum.value)
		] }),
		draw: (e, n, r) => {
			for (let i = 0; i < t.length; i++) {
				let a = c[i] ?? String(i), o = t[i] ?? 0, s = n.start(a), l = s + n.bandwidth;
				e.rect(s, r(o), l, 1, p, { id: a }), e.line(s, r(o), l, r(o), p, {
					alpha: 1,
					white: .55,
					id: a
				}), e.hitRect(a, {
					label: a,
					value: o
				}, s, r(o), l, 1);
			}
		}
	}, r);
}
export { ki as AnimatedUpdateChart, Zt as AnnotatedLineChart, En as ArrowScatterChart, et as Badge, Xt as BandChart, wt as BarChart, pe as BarScene, Mn as BeeswarmChart, Qn as BinnedScatterChart, Pn as BoxPlotChart, mr as BubbleMapChart, Je as Button, Zn as CalendarHeatmapChart, fi as CalloutChart, xn as CandlestickChart, Fe as Card, Ie as CardBody, Re as CardFooter, Le as CardHeader, me as ChartScene, Ze as Checkbox, Tn as ConnectedScatterChart, er as ContourChart, bi as CrosshairChart, nr as DensityChart, Yt as DifferenceChart, an as DivergingBarChart, ze as Divider, _e as DotBar, be as DotChart, Y as DotFrame, Se as DotHeatmap, st as DotMeter, Ae as DotPlot, ve as DotProgress, xe as DotRing, ye as DotSlider, Ce as DotSpinner, C as DotSurface, Dt as DumbbellChart, Fn as EcdfChart, bn as ErrorBarChart, ei as FocusContextChart, yi as FocusVariantsChart, Xr as ForceGraphChart, cn as FunnelChart, vn as GanttChart, Mt as GaugeChart, Tt as GroupedBarChart, he as HeatmapScene, ir as HexbinChart, Nn as HistogramChart, ne as Icon, Ye as IconButton, Sn as IntervalBandChart, Ti as IntervalEditChart, qe as Kbd, tt as Legend, nt as LegendItem, Kt as LineChart, ti as LinkedViewsChart, rt as List, it as ListItem, Et as LollipopChart, Qr as MarginalScatterChart, Xn as MatrixHeatmapChart, fn as MosaicChart, ui as MovementChart, qt as MultiLineChart, Ge as Muted, Dn as NearestPointChart, on as NormalizedBarChart, at as Notice, pi as OverlayCardChart, $r as OverlaySummaryChart, dt as Painter, pt as PainterScene, fe as Particles, Ke as Path, jt as PieChart, xi as PinDetailChart, we as PlotScene, Pt as PolarLineChart, Ft as PolarScatterChart, Rt as PolarSunburstChart, Nt as RadarChart, Lt as RadialBarChart, gn as RangeBarChart, wn as RegressionChart, Ai as RevealChart, In as RidgelineChart, ge as RingScene, vr as RouteMapChart, Fr as SankeyChart, Cn as ScatterChart, Ci as ScheduleChart, Qe as SegmentedControl, li as SlopeChart, Zr as SmallMultiplesChart, _ as Spotlight, Be as Stack, nn as StackedAreaChart, He as Stat, Ue as StatusLine, sn as StreamChart, We as Strong, Wr as SunburstChart, Xe as Switch, Ve as Text, $e as TextField, Oi as ThemedChart, di as ThresholdChart, yr as TileMapChart, ot as Tooltip, Rr as TreeChart, Hr as TreemapChart, Jt as TrendChart, br as VectorFieldChart, Ln as ViolinChart, Jr as VoronoiChart, un as WaffleChart, Ot as WaterfallChart, pr as WorldMapChart, wi as ZoomPanChart, ht as angleOf, z as cx, P as easeInOutCubic, F as easeOutCubic, J as extent, oe as fitGrid, q as formatNumber, ce as hash, ft as hitTest, te as iconNames, bt as makeScale, xt as niceTicks, k as onFrame, b as overhang, p as palette, m as paletteNames, _t as polarPoint, h as resolveColor, de as rowProfile, ue as sampleDot, K as seedOf, R as useDotCanvas, N as useFrame, M as useReducedMotion, v as useSpotlight, y as useSpotlightTarget, I as useTween };
