import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const dir = new URL("../plugins/theme/", import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = read("tokens.css");
const components = read("components.css");

const varsAfter = (css, selector) => {
	const at = css.indexOf(`${selector} {`);
	assert.notEqual(at, -1, selector);
	const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
	return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const light = varsAfter(tokens, ":root:root:root");
const dark = varsAfter(tokens, ':root:root:root[data-color-scheme="dark"]');
const deviceDark = varsAfter(tokens, ":root:root:root:not([data-color-scheme])");
const isColor = (name) => !/radius|letter-spacing/.test(name);

// The brand's own tokens, for the pairs this theme leaves alone.
const packages = fileURLToPath(new URL("../node_modules/@earendil-works/", import.meta.url));
const brandCss = readFileSync(`${packages}design-tokens/dist/pi/tokens.css`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const brand = varsAfter(brandCss, ":root");
const brandDark = { ...brand, ...varsAfter(brandCss, ':root[data-color-scheme="dark"]') };

const parse = (value, vars) => {
	const ref = /^var\((--[\w-]+)\)$/.exec(value);
	if (ref) return parse(vars[ref[1]], vars);
	const m = /^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(value);
	assert.ok(m, `not a plain colour: ${value}`);
	const [L, C, H, alpha] = [m[1] / 100, +m[2], (m[3] * Math.PI) / 180, m[4] === undefined ? 1 : +m[4]];
	const [a, b] = [C * Math.cos(H), C * Math.sin(H)];
	const [l, n, s] = [
		L + 0.3963377774 * a + 0.2158037573 * b,
		L - 0.1055613458 * a - 0.0638541728 * b,
		L - 0.0894841775 * a - 1.291485548 * b,
	].map((x) => x ** 3);
	const linear = [
		4.0767416621 * l - 3.3077115913 * n + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * n - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * n + 1.707614701 * s,
	].map((x) => Math.min(1, Math.max(0, x)));
	return { rgb: linear.map((x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)), alpha };
};
const over = (top, under) => ({ rgb: top.rgb.map((x, i) => x * top.alpha + under.rgb[i] * (1 - top.alpha)), alpha: 1 });
const luminance = ({ rgb }) => {
	const [r, g, b] = rgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const c = (name) => (name.startsWith("--") ? name : `--semantic-color-${name}`);
const contrast = (vars, fg, bg) => {
	const under = parse(vars[c(bg)], vars);
	const [x, y] = [over(parse(vars[c(fg)], vars), under), under].map(luminance);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

describe("btcjon.theme — tokens", () => {
	it("gives the chosen dark and the device's dark the same values", () => assert.deepEqual(deviceDark, dark));
	it("sets every colour in light and dark alike, so neither leaks into the other", () => {
		assert.deepEqual(Object.keys(dark).sort(), Object.keys(light).filter(isColor).sort());
	});
	it("names only tokens Elanor has", () => {
		assert.deepEqual(
			Object.keys(light).filter((name) => name.startsWith("--semantic-") && !(name in brand)),
			[],
		);
	});
});

const planes = ["background-canvas", "background-surface", "--btcjon-sunken", "--btcjon-raised"];
const pairs = [
	...planes.flatMap((bg) => [
		["text-primary", bg, 7],
		["text-secondary", bg, 4.5],
		["text-link", bg, 4.5],
		["text-information", bg, 4.5],
		["text-negative", bg, 4.5],
		["text-positive", bg, 4.5],
		["text-warning", bg, 4.5],
		["border-primary", bg, 3],
		["focus-ring", bg, 3],
		["focus-halo", bg, 3],
	]),
	...["", "-hover"].map((state) => ["text-secondary", `background-fill-secondary${state}`, 4.5]),
	...["", "-hover", "-active"].flatMap((state) => [
		["text-primary", `background-fill-secondary${state}`, 7],
		["text-on-secondary-fill", `background-fill-secondary${state}`, 4.5],
		["text-on-secondary-fill-information", `background-fill-secondary-information${state}`, 4.5],
		["text-on-inverse-fill", `background-fill-inverse${state}`, 4.5],
		["text-on-primary-fill", `background-fill-primary${state}`, 4.5],
		["icon-on-selected-fill", `background-fill-selected${state}`, 3],
		["background-fill-selected", `background-fill-secondary${state}`, 3],
	]),
	...["", "-comment", "-punctuation", "-keyword", "-string"].map((role) => [
		`text-code${role}`,
		"background-fill-secondary",
		4.5,
	]),
];

describe("btcjon.theme — contrast", () => {
	for (const [scheme, own, base] of [
		["light", light, brand],
		["dark", dark, brandDark],
	]) {
		it(`meets WCAG AA in ${scheme}`, () => {
			const vars = { ...base, ...own };
			const low = pairs
				.map(([fg, bg, least]) => ({ fg, bg, least, is: contrast(vars, fg, bg) }))
				.filter(({ is, least }) => is < least)
				.map(({ fg, bg, least, is }) => `${fg} on ${bg}: ${is.toFixed(2)} < ${least}`);
			assert.deepEqual(low, []);
		});
	}
});

describe("btcjon.theme — components", () => {
	const rules = components.replace(/@keyframes [\w-]+ \{(?:[^{}]*\{[^{}]*\})*\s*\}/g, "");
	const selectors = [...rules.matchAll(/([^{};]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith("@"));
	it("keeps every rule at no specificity, so a plugin's own class wins", () => {
		assert.ok(selectors.length > 20);
		for (const selector of selectors) {
			// What is left without `:where(…)`, `&` and pseudo-elements must be nothing.
			let rest = selector.replace(/::[\w-]+/g, "").replace(/&/g, "");
			for (let at = rest.indexOf(":where("); at !== -1; at = rest.indexOf(":where(")) {
				let depth = 0;
				let end = at + 6;
				do depth += rest[end] === "(" ? 1 : rest[end] === ")" ? -1 : 0;
				while (++end < rest.length && depth > 0);
				rest = rest.slice(0, at) + rest.slice(end);
			}
			assert.equal(rest.replace(/[\s,]/g, ""), "", selector);
		}
	});
	it("turns Stop's ring and pulses the working mark only when motion is welcome", () => {
		const at = components.indexOf("@media (prefers-reduced-motion: no-preference) {");
		assert.match(components.slice(at), /\[data-composer-stop\]\)::before \{[^}]*animation: btcjon-spin/);
		assert.match(
			components.slice(at),
			/\[data-working\]\[aria-hidden\]\) \{[^}]*animation: btcjon-beacon [^;]*!important/,
		);
		assert.doesNotMatch(components.slice(0, at), /animation: (?!none)/);
	});
	it("names the hooks the transcript has", () => {
		const transcript = `${packages}pi-roam/plugins/transcript/`;
		assert.match(readFileSync(`${transcript}composer.tsx`, "utf8"), /data-composer-stop=/);
		assert.match(readFileSync(`${transcript}rows/working-mark.tsx`, "utf8"), /aria-hidden\s[\s\S]*data-working=/);
	});
	it("leaves focus rings and sizes to Elanor", () => {
		assert.doesNotMatch(
			components,
			/[;{]\s*(outline|padding|margin|inline-size|block-size|width|height|font|gap|display|position)[\w-]*\s*:/,
		);
	});
	it("names components Elanor has", () => {
		const css = readFileSync(`${packages}elanor-react/dist/elanor.min.css`, "utf8");
		const names = new Set([...components.matchAll(/="\s?([\w-]+-module_\w+)"/g)].map((m) => m[1]));
		assert.deepEqual(
			[...names].filter((name) => !css.includes(`.${name}__`)),
			[],
		);
	});
});
