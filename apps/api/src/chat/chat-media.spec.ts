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
