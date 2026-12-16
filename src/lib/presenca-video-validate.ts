import { VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS, type VideoMime } from "./presenca-media";

type Box = { kind: string; start: number; end: number };
// ISO BMFF / QuickTime structural validation. Not a complete decoder or malware scanner.
export function validateVideo(bytes: Uint8Array, mime: VideoMime): { duration: number } {
  if (bytes.byteLength < 32 || bytes.byteLength > VIDEO_MAX_BYTES) throw new Error("Tamanho de vídeo inválido.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (p: number) => String.fromCharCode(bytes[p], bytes[p+1], bytes[p+2], bytes[p+3]);
  let inspected = 0;
  function boxes(start: number, end: number): Box[] {
    const found: Box[] = [];
    let pos = start;
    while (pos < end) {
      if (++inspected > 4096 || end - pos < 8) throw new Error("Estrutura de vídeo inválida.");
      let size = view.getUint32(pos); const kind = text(pos + 4); let header = 8;
      if (size === 1) {
        if (end - pos < 16 || view.getUint32(pos + 8) !== 0) throw new Error("Tamanho de vídeo inválido.");
        size = view.getUint32(pos + 12); header = 16;
      } else if (size === 0) size = end - pos;
      if (size < header || size > end - pos) throw new Error("Estrutura de vídeo inválida.");
      found.push({ kind, start: pos + header, end: pos + size }); pos += size;
    }
    return found;
  }
  const top = boxes(0, bytes.byteLength);
  const ftyp = top.find(x => x.kind === "ftyp");
  const moov = top.find(x => x.kind === "moov");
  if (!ftyp || ftyp.end - ftyp.start < 8 || !moov || !top.some(x => x.kind === "mdat" && x.end > x.start)) throw new Error("Escolha um vídeo MP4 ou MOV válido.");
  const brand = text(ftyp.start);
  if ((mime === "video/quicktime") !== (brand === "qt  ")) throw new Error("O formato do vídeo não corresponde ao arquivo.");
  const movie = boxes(moov.start, moov.end);
  const mvhd = movie.find(x => x.kind === "mvhd");
  if (!mvhd) throw new Error("Duração não identificada.");
  const version = bytes[mvhd.start]; const scaleAt = mvhd.start + (version === 1 ? 20 : 12);
  if ((version !== 0 && version !== 1) || mvhd.end < scaleAt + (version === 1 ? 12 : 8)) throw new Error("Duração não identificada.");
  const scale = view.getUint32(scaleAt);
  const ticks = version === 1 ? Number(view.getBigUint64(scaleAt + 4)) : view.getUint32(scaleAt + 4);
  const duration = ticks / scale;
  if (!Number.isFinite(duration) || duration <= 0 || duration > VIDEO_MAX_SECONDS + 0.05) throw new Error("Escolha um vídeo de até 30 segundos.");
  const supported = new Set(["avc1", "avc3", "hvc1", "hev1"]);
  let videoTrack = false;
  for (const track of movie.filter(x => x.kind === "trak")) {
    const mdia = boxes(track.start, track.end).find(x => x.kind === "mdia");
    if (!mdia) continue;
    const media = boxes(mdia.start, mdia.end);
    const handler = media.find(x => x.kind === "hdlr");
    if (!handler || handler.end < handler.start + 12 || text(handler.start + 8) !== "vide") continue;
    const minf = media.find(x => x.kind === "minf");
    const stbl = minf && boxes(minf.start, minf.end).find(x => x.kind === "stbl");
    const stsd = stbl && boxes(stbl.start, stbl.end).find(x => x.kind === "stsd");
    if (!stsd || stsd.end < stsd.start + 8) continue;
    const entries = boxes(stsd.start + 8, stsd.end);
    if (entries.length !== view.getUint32(stsd.start + 4) || !entries.length) throw new Error("Estrutura de vídeo inválida.");
    if (entries.every(x => supported.has(x.kind) && x.end - x.start >= 78)) videoTrack = true;
  }
  if (!videoTrack) throw new Error("Vídeo incompatível. Use MP4/MOV com H.264 ou HEVC.");
  return { duration };
}
