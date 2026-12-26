/* A swarm of cursors builds the page: they rule the grid, drag out the boxes, type the text, drop in the pictures and
   pour the colours. The page is complete without this file; it only hides the parts and gives them back one by one.
   The script in index.html's <head> decides whether to play (once per tab, never with reduced motion) and adds
   .building. A click, a key, or resizing the window finishes at once. */
(() => {
	"use strict";

	const root = document.documentElement;
	const GRID = 40;
	const SVG = "http://www.w3.org/2000/svg";
	const ARROW = ["#", "##", "#o#", "#oo#", "#ooo#", "#oooo#", "#ooooo#", "#oooooo#", "#ooo####", "#o#oo#", "## #oo#", "#   ##"];
	const BEAM = ["### ###", "#oo#oo#", "###o###", "  #o#", "  #o#", "  #o#", "  #o#", "  #o#", "###o###", "#oo#oo#", "### ###"];

	let stop = null;

	function pixels(rows, name) {
		const svg = document.createElementNS(SVG, "svg");
		const width = Math.max(...rows.map(r => r.length));
		svg.setAttribute("class", name);
		svg.setAttribute("viewBox", `0 0 ${width} ${rows.length}`);
		svg.setAttribute("width", width * 2);
		svg.setAttribute("height", rows.length * 2);
		for (const [char, color] of [["#", "#000"], ["o", "#fff"]]) {
			let d = "";
			rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === char) d += `M${x} ${y}h1v1h-1z`; }));
			const path = document.createElementNS(SVG, "path");
			path.setAttribute("d", d);
			path.setAttribute("fill", color);
			svg.append(path);
		}
		return svg;
	}

	function build() {
		if (stop) stop();
		root.classList.add("building");

		const all = selector => [...document.querySelectorAll(selector)];
		const random = (min, max) => min + Math.random() * (max - min);
		const wide = root.clientWidth;
		const tall = Math.max(root.scrollHeight, innerHeight);
		const layer = document.createElement("div");
		layer.id = "swarm";
		layer.setAttribute("aria-hidden", "true");
		layer.style.height = tall + "px";
		document.body.append(layer);

		let over = false;
		let frame = 0;
		const tweens = new Set();
		const originals = new Map();
		const canvases = [];

		// ------------------------------------------------------------ time

		function tick(now) {
			for (const t of [...tweens]) {
				t.start ??= now;
				const p = Math.min(1, (now - t.start) / t.time);
				t.step(p);
				if (p === 1) {
					tweens.delete(t);
					t.done();
				}
			}
			if (!over) frame = requestAnimationFrame(tick);
		}

		// After finish() nothing resolves any more, so every running job simply stops where it is.
		const tween = (time, step) => new Promise(done => tweens.add({ time, step, done }));
		const wait = time => tween(time, () => {});
		const settle = p => 1 - (1 - p) ** 3;

		function add(name, x = 0, y = 0, w, h) {
			const el = document.createElement("div");
			el.className = name;
			if (w !== undefined) el.style.width = w + "px";
			if (h !== undefined) el.style.height = h + "px";
			el.style.transform = `translate(${x}px, ${y}px)`;
			layer.append(el);
			return el;
		}

		function box(el) {
			const r = el.getBoundingClientRect();
			return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
		}

		// ------------------------------------------------------------ cursors

		class Cursor {
			constructor() {
				const side = Math.floor(random(0, 4));
				this.el = add("cursor");
				this.el.append(pixels(ARROW, "arrow"), pixels(BEAM, "beam"));
				this.tool("arrow");
				this.at(
					side === 0 ? -30 : side === 1 ? wide + 10 : random(0, wide),
					side === 2 ? -30 : side === 3 ? innerHeight + 10 : random(0, innerHeight));
			}

			tool(name) {
				this.el.dataset.tool = name;
			}

			at(x, y) {
				this.x = x;
				this.y = y;
				this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
			}

			// Hands don't move in straight lines: bend the path a little.
			go(x, y) {
				const { x: x0, y: y0 } = this;
				const far = Math.hypot(x - x0, y - y0);
				const bend = random(-0.22, 0.22);
				const mx = (x0 + x) / 2 - (y - y0) * bend;
				const my = (y0 + y) / 2 + (x - x0) * bend;
				return tween(Math.min(520, 160 + far * 0.45), p => {
					const e = settle(p);
					const q = 1 - e;
					this.at(q * q * x0 + 2 * q * e * mx + e * e * x, q * q * y0 + 2 * q * e * my + e * e * y);
				});
			}
		}

		const idle = [];
		const jobs = [];

		// A job starts once what it needs is done, with whichever free cursor is nearest.
		function job(target, run, ...needs) {
			return new Promise(done => {
				Promise.all(needs).then(() => {
					jobs.push({ target, run, done });
					assign();
				});
			});
		}

		function assign() {
			while (jobs.length && idle.length && !over) {
				const next = jobs.shift();
				const spot = box(next.target);
				let best = 0;
				idle.forEach((c, i) => {
					if (Math.hypot(c.x - spot.x, c.y - spot.y) < Math.hypot(idle[best].x - spot.x, idle[best].y - spot.y)) best = i;
				});
				const [cursor] = idle.splice(best, 1);
				next.run(cursor, next.target).then(() => {
					cursor.tool("arrow");
					idle.push(cursor);
					next.done();
					assign();
				});
			}
		}

		// ------------------------------------------------------------ what a cursor can do

		async function rule(cursor, line) {
			const long = line.down ? tall : wide;
			const el = add("line", 0, 0, line.down ? 1 : long, line.down ? long : 1);
			const place = p => {
				const from = line.back ? long * (1 - p) : 0;
				el.style.transform = line.down
					? `translate(${line.pos}px, ${from}px) scaleY(${p})`
					: `translate(${from}px, ${line.pos}px) scaleX(${p})`;
				const tip = line.back ? from : long * p;
				cursor.at(line.down ? line.pos : tip, line.down ? tip : line.pos);
			};
			place(0);
			await tween(random(380, 560), p => place(settle(p)));
			el.classList.add("set");
		}

		async function draw(cursor, el) {
			const b = box(el);
			await cursor.go(b.x, b.y);
			const rubber = add("rubber", b.x, b.y, 0, 0);
			await tween(200 + b.w * 0.12, p => {
				const e = settle(p);
				rubber.style.width = b.w * e + "px";
				rubber.style.height = b.h * e + "px";
				cursor.at(b.x + b.w * e, b.y + b.h * e);
			});
			rubber.remove();
			el.classList.add("drawn");
		}

		async function type(cursor, el) {
			const text = el.textContent;
			const shown = document.createElement("span");
			const rest = document.createElement("span");
			originals.set(el, text);
			rest.className = "untyped";
			rest.textContent = text;
			el.replaceChildren(shown, rest);
			cursor.tool("text");
			const start = box(el);
			await cursor.go(start.x, start.y + start.h / 2 - 11);
			el.classList.add("typed");
			await tween(Math.min(900, 120 + text.length * 34), p => {
				const n = Math.round(text.length * p);
				if (shown.textContent.length === n) return;
				shown.textContent = text.slice(0, n);
				rest.textContent = text.slice(n);
				const line = [...shown.getClientRects()].pop();
				if (line) cursor.at(line.right + scrollX + 1, line.top + scrollY + line.height / 2 - 11);
			});
			el.textContent = text;
			originals.delete(el);
		}

		async function place(cursor, el) {
			const b = box(el);
			const ghost = el.cloneNode(true);
			Object.assign(ghost.style, { width: b.w + "px", height: b.h + "px", visibility: "visible" });
			// Pick it up just above its place, then carry it in.
			await cursor.go(b.x + random(-90, 90), b.y - random(70, 130));
			const x0 = cursor.x - b.w * 0.6;
			const y0 = cursor.y - b.h * 0.6;
			ghost.style.transform = `translate(${x0}px, ${y0}px)`;
			layer.insertBefore(ghost, layer.firstChild);
			await tween(340, p => {
				const e = settle(p);
				const x = x0 + (b.x - x0) * e;
				const y = y0 + (b.y - y0) * e;
				ghost.style.transform = `translate(${x}px, ${y}px)`;
				cursor.at(x + b.w * 0.6, y + b.h * 0.6);
			});
			ghost.remove();
			el.classList.add("placed");
		}

		// The portrait comes in as a few big pixels that get finer with each sweep.
		async function portrait(cursor, el) {
			const b = box(el);
			const img = el.querySelector("img");
			await Promise.race([img.decode().catch(() => {}), wait(1500)]);
			await cursor.go(b.x, b.y + b.h * 0.2);
			if (!img.naturalWidth) {
				img.classList.add("placed");
				return;
			}
			const canvas = document.createElement("canvas");
			canvases.push(canvas);
			el.append(canvas);
			for (const size of [5, 10, 20, 40, 80]) {
				canvas.width = canvas.height = size;
				canvas.getContext("2d").drawImage(img, 0, 0, size, size);
				const from = cursor.x;
				const to = from > b.x + b.w / 2 ? b.x : b.x + b.w;
				const y0 = cursor.y;
				await tween(190, p => cursor.at(from + (to - from) * p, y0 + b.h * 0.14 * p));
			}
			img.classList.add("placed");
			canvas.remove();
		}

		async function paint(cursor, el) {
			const b = box(el);
			const x = b.x + b.w * random(0.35, 0.65);
			const y = b.y + Math.min(b.h * 0.5, 60);
			cursor.tool("paint");
			await cursor.go(x, y);
			el.classList.add("painted");
			for (const text of [el, ...el.querySelectorAll("[data-type]")]) {
				if (!text.parentElement.closest("[data-box]:not(.painted)")) text.classList.add("inked");
			}
			const color = getComputedStyle(el).backgroundColor;
			const fill = { backgroundColor: "transparent", backgroundImage: `linear-gradient(${color}, ${color})`, backgroundRepeat: "no-repeat", backgroundPosition: "50% 50%" };
			el.animate([{ ...fill, backgroundSize: "0% 100%" }, { ...fill, backgroundSize: "100% 100%" }], { duration: 260, easing: "steps(8)" });
			splash(x, y);
			await wait(120);
		}

		async function ink(cursor, el) {
			const b = box(el);
			cursor.tool("paint");
			await cursor.go(b.x + b.w * 0.5, b.y + b.h * 0.5);
			el.classList.add("inked");
			splash(cursor.x, cursor.y);
			await wait(100);
		}

		function splash(x, y) {
			for (let i = 0; i < 6; i++) {
				const chip = add("chip", x, y);
				const angle = random(0, Math.PI * 2);
				const far = random(16, 40);
				tween(320, p => {
					const e = settle(p) * far;
					chip.style.transform = `translate(${x + Math.cos(angle) * e}px, ${y + Math.sin(angle) * e}px)`;
					chip.style.opacity = 1 - p;
				}).then(() => chip.remove());
			}
		}

		// ------------------------------------------------------------ the plan

		async function play() {
			await Promise.race([document.fonts ? document.fonts.ready : null, wait(900)]);

			const lines = [];
			for (let x = 0; x < wide; x += GRID) lines.push({ down: true, pos: x, back: (x / GRID) % 2 === 1 });
			for (let y = 0; y < tall; y += GRID) lines.push({ down: false, pos: y, back: (y / GRID) % 2 === 1 });
			const crew = Array.from({ length: wide < 720 ? 14 : 30 }, () => new Cursor());
			await Promise.all(crew.map(async (cursor, i) => {
				await wait(i * 9);
				for (let n = i; n < lines.length; n += crew.length) await rule(cursor, lines[n]);
			}));
			idle.push(...crew);
			// Once the last lines have faded to their real colour, the page's own grid takes over.
			wait(400).then(() => {
				root.classList.add("gridded");
				for (const line of layer.querySelectorAll(".line")) line.remove();
			});

			// Boxes first, outer before inner; then what is inside a box; its colour last.
			const drawn = new Map();
			const done = [];
			for (const el of all("[data-box]")) {
				const outer = el.parentElement.closest("[data-box]");
				drawn.set(el, job(el, draw, outer && drawn.get(outer)));
			}
			const painted = new Map();
			const inside = new Map([...drawn.keys()].map(el => [el, [drawn.get(el)]]));
			const put = (el, run) => {
				const owner = el.closest("[data-box]");
				const work = job(el, run, owner && drawn.get(owner));
				if (owner) inside.get(owner).push(work);
				else done.push(work);
				return work;
			};
			for (const el of all(".avatar")) put(el, portrait);
			for (const el of all("[data-place]")) if (!el.closest(".avatar")) put(el, place);
			for (const el of all("[data-type]")) {
				const typed = put(el, type);
				if (!el.closest("[data-box]")) done.push(job(el, ink, typed));
			}
			for (const el of drawn.keys()) {
				const outer = el.parentElement.closest("[data-box]");
				painted.set(el, job(el, paint, ...inside.get(el), outer && painted.get(outer)));
			}
			await Promise.all([...done, ...painted.values()]);

			// Everyone leaves by the nearest side.
			await Promise.all(crew.map(async cursor => {
				await wait(random(0, 260));
				await cursor.go(cursor.x < wide / 2 ? -40 : wide + 20, cursor.y + random(-160, 160));
			}));
			finish();
		}

		function finish() {
			if (over) return;
			over = true;
			stop = null;
			cancelAnimationFrame(frame);
			clearTimeout(limit);
			for (const [name, on] of events) removeEventListener(name, on);
			for (const [el, text] of originals) el.textContent = text;
			for (const canvas of canvases) canvas.remove();
			layer.remove();
			root.classList.remove("building", "gridded");
			for (const el of all(".drawn, .typed, .placed, .painted, .inked")) {
				el.classList.remove("drawn", "typed", "placed", "painted", "inked");
			}
		}

		// Phones resize the window's height when their address bar hides: only a new width counts.
		const events = [
			["pointerdown", finish],
			["keydown", finish],
			["resize", () => { if (root.clientWidth !== wide) finish(); }],
		];
		for (const [name, on] of events) addEventListener(name, on);
		const limit = setTimeout(finish, 15000);
		stop = finish;
		frame = requestAnimationFrame(tick);
		play().catch(error => {
			console.error(error);
			finish();
		});
	}

	clearTimeout(window.swarmLimit);
	document.querySelector(".again").addEventListener("click", () => {
		scrollTo(0, 0);
		build();
	});
	if (root.classList.contains("building")) build();
})();
