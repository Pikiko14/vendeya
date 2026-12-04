import sharp from 'sharp';
import { detectAudio, prepareAgentMedia } from './chat-media';

describe('fotos y audios del asesor', () => {
  it('reconoce audios por su firma, no por la extensión', () => {
    expect(detectAudio(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)]))).toBe('ogg');
    expect(detectAudio(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(20)]))).toBe('webm');
    expect(detectAudio(Buffer.concat([Buffer.from('ID3'), Buffer.alloc(20)]))).toBe('mp3');
    expect(detectAudio(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(10)]))).toBe('mp4');
    expect(detectAudio(Buffer.from('<script>alert(1)</script>'))).toBeNull();
  });

  it('convierte las fotos a JPEG', async () => {
    const png = await sharp({ create: { width: 40, height: 30, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 0.5 } } }).png().toBuffer();
    const r = await prepareAgentMedia(png);
    expect(r).toMatchObject({ kind: 'image', mime: 'image/jpeg', ext: 'jpg' });
    expect((await sharp(r.data).metadata()).format).toBe('jpeg');
  });

  it('rechaza archivos que no son foto ni audio', async () => {
    await expect(prepareAgentMedia(Buffer.from('%PDF-1.7 documento cualquiera'))).rejects.toThrow('Solo puedes enviar fotos');
  });

  it('una nota de voz OGG se envía aunque no haya conversión disponible', async () => {
    const r = await prepareAgentMedia(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200)]));
    expect(r).toMatchObject({ kind: 'audio', mime: 'audio/ogg' });
  });
});

import { classifyInbound, safeFilename } from './chat-media';

describe('adjuntos que envía el cliente', () => {
  const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40)]);
  const mp4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(40)]);
  const pdf = Buffer.from('%PDF-1.7 contenido de prueba con varios bytes');
  const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40)]);

  it('nota de voz, video, documentos y stickers', () => {
    expect(classifyInbound(ogg, { kind: 'AUDIO' })).toMatchObject({ type: 'AUDIO', ext: 'ogg' });
    expect(classifyInbound(mp4, { kind: 'VIDEO', mime: 'video/mp4' })).toMatchObject({ type: 'VIDEO', ext: 'mp4' });
    expect(classifyInbound(mp4, { mime: 'audio/mp4' })).toMatchObject({ type: 'AUDIO', ext: 'm4a' });
    expect(classifyInbound(pdf, { filename: 'factura.pdf' })).toMatchObject({ type: 'DOCUMENT', ext: 'pdf', filename: 'factura.pdf' });
    expect(classifyInbound(docx, { filename: 'lista.xlsx' })).toMatchObject({ type: 'DOCUMENT', ext: 'xlsx' });
  });

  it('rechaza lo que no reconoce o pesa demasiado, aunque diga ser otra cosa', () => {
    expect(classifyInbound(Buffer.from('<html><script>alert(1)</script></html>'), { kind: 'DOCUMENT', mime: 'application/pdf', filename: 'x.pdf' })).toBeNull();
    expect(classifyInbound(Buffer.from('MZ\x90\x00 ejecutable de windows....'), { filename: 'programa.exe' })).toBeNull();
    expect(classifyInbound(Buffer.alloc(17 * 1024 * 1024), {})).toBeNull();
  });

  it('nombres de archivo seguros', () => {
    expect(safeFilename('../../etc/passwd')).toBe('passwd');
    expect(safeFilename(String.raw`C:\Users\a\cotización <final>.pdf`)).toBe('cotización final.pdf');
  });
});
