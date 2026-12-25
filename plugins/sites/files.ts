// The sites' files: `<home>/.local/share/pi/btcjon-sites/<slug>/`. Every path is made from a checked slug and checked
// segments, and what is read is resolved first, so neither `..` nor a symlink leads out of a site's folder.
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { join, sep } from "node:path";
import { isValidSlug, safeSegments } from "./helpers.ts";

export function sitesRoot(home: string): string {
	return join(home, ".local", "share", "pi", "btcjon-sites");
}

function folderOf(root: string, slug: string): string {
	if (!isValidSlug(slug)) throw new Error("btcjon-sites: not a slug");
	return join(root, slug);
}

/** Replaces the site's page whole and answers how many files the site has. */
export async function writePage(root: string, slug: string, html: string): Promise<number> {
	const folder = folderOf(root, slug);
	await mkdir(folder, { recursive: true, mode: 0o700 });
	if ((await realpath(folder)) !== join(await realpath(root), slug)) {
		throw new Error("btcjon-sites: the site's folder is a link");
	}
	const draft = join(folder, `.${randomUUID()}.tmp`);
	try {
		await writeFile(draft, html, { flag: "wx", mode: 0o600 });
		await rename(draft, join(folder, "index.html"));
	} catch (error) {
		await rm(draft, { force: true });
		throw error;
	}
	return (await listFiles(root, slug)).length;
}

/** The site's served files, relative to its folder: no hidden ones, no links. */
export async function listFiles(root: string, slug: string): Promise<string[]> {
	const folder = folderOf(root, slug);
	const found: string[] = [];
	const visit = async (below: string): Promise<void> => {
		for (const entry of await readdir(join(folder, below), { withFileTypes: true })) {
			if (entry.name.startsWith(".")) continue;
			const path = below === "" ? entry.name : `${below}/${entry.name}`;
			if (entry.isDirectory()) await visit(path);
			else if (entry.isFile()) found.push(path);
		}
	};
	await visit("");
	return found;
}

/** A file of the site by its decoded path, `undefined` when there is none or it is not the site's to serve. */
export async function readSiteFile(
	root: string,
	slug: string,
	path: string,
): Promise<{ readonly name: string; readonly bytes: Buffer } | undefined> {
	const segments = safeSegments(path);
	if (segments === undefined || !isValidSlug(slug)) return undefined;
	try {
		const folder = join(await realpath(root), slug);
		const file = await realpath(join(folder, ...segments));
		if (!file.startsWith(folder + sep)) return undefined;
		return { name: segments.at(-1)!, bytes: await readFile(file) };
	} catch (error) {
		if (["ENOENT", "ENOTDIR", "EISDIR", "ENAMETOOLONG"].includes((error as NodeJS.ErrnoException).code ?? "")) {
			return undefined;
		}
		throw error;
	}
}

export async function removeSite(root: string, slug: string): Promise<void> {
	await rm(folderOf(root, slug), { recursive: true, force: true });
}
