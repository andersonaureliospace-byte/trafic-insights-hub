// Pasta de criativos no computador (Chrome/Edge). Lembra a pasta de cada cliente neste navegador; os arquivos só saem do
// computador quando viram anúncio.
export interface Criativo {
  nome: string; // caminho dentro da pasta
  file: File;
  tipo: "imagem" | "video";
  url: string;
  formato?: string;
}
type Pasta = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(o: { mode: "read" }): Promise<PermissionState>;
  requestPermission(o: { mode: "read" }): Promise<PermissionState>;
};
type Janela = Window & { showDirectoryPicker?: (o: { id?: string; mode: "read" }) => Promise<Pasta> };

const IMG = /\.(jpe?g|png|webp|jfif)$/i;
const VID = /\.(mp4|mov|m4v)$/i;
export const temPasta = () => typeof (window as Janela).showDirectoryPicker === "function";

function banco<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  return new Promise((ok) => {
    const r = indexedDB.open("hype-criativos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("pastas");
    r.onerror = () => ok(undefined);
    r.onsuccess = () => {
      const t = f(r.result.transaction("pastas", modo).objectStore("pastas"));
      t.onsuccess = () => {
        ok(t.result as T);
        r.result.close();
      };
      t.onerror = () => ok(undefined);
    };
  });
}
export const pastaSalva = (conta: string) => banco<Pasta>("readonly", (s) => s.get(conta)).catch(() => undefined);

export async function escolherPasta(conta: string): Promise<Pasta | null> {
  try {
    const p = await (window as Janela).showDirectoryPicker!({ id: `hype${conta}`.slice(0, 32), mode: "read" });
    await banco("readwrite", (s) => s.put(p, conta)).catch(() => {});
    return p;
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
}
export async function liberada(p: Pasta, pedir: boolean): Promise<boolean> {
  if ((await p.queryPermission({ mode: "read" })) === "granted") return true;
  return pedir && (await p.requestPermission({ mode: "read" })) === "granted";
}

async function varrer(p: Pasta, prefixo: string, nivel: number, out: Array<{ nome: string; file: File }>) {
  for await (const h of p.values()) {
    if (out.length >= 400) return;
    if (h.kind === "directory") {
      if (nivel < 2) await varrer(h as Pasta, `${prefixo}${h.name}/`, nivel + 1, out);
    } else if (IMG.test(h.name) || VID.test(h.name)) out.push({ nome: prefixo + h.name, file: await (h as FileSystemFileHandle).getFile() });
  }
}

const FORMATOS: Array<[string, number]> = [["1:1", 1], ["4:5", 0.8], ["3:4", 0.75], ["9:16", 0.5625], ["16:9", 1.7778]];
const nomeFormato = (l: number, a: number) => FORMATOS.find(([, r]) => Math.abs(l / a - r) < 0.03)?.[0] ?? `${l}x${a}`;
function medir(tipo: Criativo["tipo"], url: string): Promise<string | undefined> {
  return new Promise((ok) => {
    const t = setTimeout(() => ok(undefined), 5000);
    const fim = (l: number, a: number) => {
      clearTimeout(t);
      ok(l && a ? nomeFormato(l, a) : undefined);
    };
    if (tipo === "imagem") {
      const i = new Image();
      i.onload = () => fim(i.naturalWidth, i.naturalHeight);
      i.onerror = () => fim(0, 0);
      i.src = url;
    } else {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => fim(v.videoWidth, v.videoHeight);
      v.onerror = () => fim(0, 0);
      v.src = url;
    }
  });
}

// A Meta só aceita JPG e PNG: webp vira JPG aqui mesmo, e jfif já é JPG com outro nome.
async function normalizar(nome: string, file: File): Promise<{ nome: string; file: File }> {
  const novo = (n: string) => n.replace(/\.(webp|jfif)$/i, ".jpg");
  if (/\.jfif$/i.test(nome)) return { nome: novo(nome), file: new File([file], novo(file.name), { type: "image/jpeg", lastModified: file.lastModified }) };
  if (!/\.webp$/i.test(nome)) return { nome, file };
  const img = await createImageBitmap(file);
  const c = document.createElement("canvas");
  [c.width, c.height] = [img.width, img.height];
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; // transparência vira branco
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0);
  img.close();
  const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", 0.95));
  if (!b) throw new Error("conversão falhou");
  return { nome: novo(nome), file: new File([b], novo(file.name), { type: "image/jpeg", lastModified: file.lastModified }) };
}

export async function prepararCriativos(arqs: Array<{ nome: string; file: File }>): Promise<Criativo[]> {
  const recentes = arqs.filter((a) => IMG.test(a.nome) || VID.test(a.nome)).sort((a, b) => b.file.lastModified - a.file.lastModified).slice(0, 60);
  const prontos = await Promise.all(recentes.map((a) => normalizar(a.nome, a.file).catch(() => null))); // arquivo corrompido fica de fora
  return Promise.all(
    prontos.filter((a) => a !== null).map(async ({ nome, file }) => {
      const tipo = VID.test(nome) ? ("video" as const) : ("imagem" as const);
      const url = URL.createObjectURL(file);
      return { nome, file, tipo, url, formato: await medir(tipo, url) };
    }),
  );
}
export async function lerPasta(p: Pasta): Promise<Criativo[]> {
  const out: Array<{ nome: string; file: File }> = [];
  await varrer(p, "", 0, out);
  return prepararCriativos(out);
}
