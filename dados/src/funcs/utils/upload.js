/**
 * upload.js — Serviço de upload de arquivos
 *
 * Primário : Catbox.moe  — gratuito, permanente, sem API key, sem expiração
 * Fallback  : 0x0.st     — gratuito, sem API key
 *
 * Interface pública preservada:
 *   export default async function upload(buffer, deleteAfter10Min?) → URL string
 */

// ── Detector de tipo de arquivo (mantido do original) ─────────────────
class FileTypeDetector {
    static mimeCache = new Map();

    static SIGNATURES = {
        'ffd8ff':             { ext: 'jpg',  mime: 'image/jpeg' },
        '89504e47':           { ext: 'png',  mime: 'image/png' },
        '47494638':           { ext: 'gif',  mime: 'image/gif' },
        '52494646': {
            handler: (b) => ({
                '57454250': { ext: 'webp', mime: 'image/webp' },
                '41564920': { ext: 'avi',  mime: 'video/x-msvideo' },
                '57415645': { ext: 'wav',  mime: 'audio/wav' },
            })[b.toString('hex', 8, 12)] || { ext: 'bin', mime: 'application/octet-stream' },
        },
        '49492a00':           { ext: 'tiff', mime: 'image/tiff' },
        '4d4d002a':           { ext: 'tiff', mime: 'image/tiff' },
        '1a45dfa3':           { ext: 'mkv',  mime: 'video/x-matroska' },
        '424d':               { ext: 'bmp',  mime: 'image/bmp' },
        '0000001c66747970': {
            handler: (b) => b.toString('hex', 16, 24) === '6d703432'
                ? { ext: 'm4a', mime: 'audio/mp4' }
                : { ext: 'mp4', mime: 'video/mp4' },
        },
        '0000002066747970':   { ext: 'mp4',  mime: 'video/mp4' },
        '4f676753':           { ext: 'ogg',  mime: 'audio/ogg' },
        '494433':             { ext: 'mp3',  mime: 'audio/mpeg' },
        '25504446':           { ext: 'pdf',  mime: 'application/pdf' },
        '504b0304':           { ext: 'zip',  mime: 'application/zip' },
        '526172211a0700':     { ext: 'rar',  mime: 'application/vnd.rar' },
        '377abcaf271c':       { ext: '7z',   mime: 'application/x-7z-compressed' },
        '4d5a':               { ext: 'exe',  mime: 'application/x-ms-download' },
        '7b22':               { ext: 'json', mime: 'application/json' },
        '3c3f786d6c':         { ext: 'xml',  mime: 'application/xml' },
        '3c21444f4354595045': { ext: 'html', mime: 'text/html' },
    };

    static detect(buffer) {
        if (!Buffer.isBuffer(buffer) || buffer.length < 8) {
            return { ext: 'bin', mime: 'application/octet-stream' };
        }
        const cacheKey = buffer.toString('hex', 0, 12);
        if (this.mimeCache.has(cacheKey)) return this.mimeCache.get(cacheKey);

        for (let len = 16; len >= 2; len -= 2) {
            const hex = buffer.toString('hex', 0, len / 2);
            if (this.SIGNATURES[hex]) {
                const sig = this.SIGNATURES[hex];
                const result = typeof sig.handler === 'function' ? sig.handler(buffer) : sig;
                if (result) { this.mimeCache.set(cacheKey, result); return result; }
            }
        }

        const text = buffer.toString('utf8', 0, 50).trim().toLowerCase();
        if (text.startsWith('<!doctype html') || text.startsWith('<html>')) return { ext: 'html', mime: 'text/html' };
        if (text.startsWith('<?xml')) return { ext: 'xml', mime: 'application/xml' };

        const fallback = { ext: 'txt', mime: 'text/plain' };
        this.mimeCache.set(cacheKey, fallback);
        return fallback;
    }
}

// ── Upload para Catbox.moe (primário) ─────────────────────────────────
// Gratuito, permanente, sem conta necessária.
// Limite: 200MB por arquivo. Retorna URL direta.
async function uploadCatbox(buffer, ext, mime) {
    const form = new FormData();
    form.append('reqtype', 'fileupload');
    form.append('fileToUpload', new Blob([buffer], { type: mime }), `file.${ext}`);

    const res = await fetch('https://catbox.moe/user/api.php', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) throw new Error(`Catbox HTTP ${res.status}`);

    const url = (await res.text()).trim();
    if (!url.startsWith('https://')) throw new Error(`Catbox resposta inválida: ${url}`);
    return url;
}

// ── Upload para 0x0.st (fallback) ────────────────────────────────────
// Gratuito, sem conta. Arquivos persistem pelo menos 1 ano.
async function upload0x0(buffer, ext, mime) {
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mime }), `file.${ext}`);

    const res = await fetch('https://0x0.st', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) throw new Error(`0x0.st HTTP ${res.status}`);

    const url = (await res.text()).trim();
    if (!url.startsWith('https://')) throw new Error(`0x0.st resposta inválida: ${url}`);
    return url;
}

// ── Função principal exportada ────────────────────────────────────────
const MAX_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

/**
 * Faz upload de um buffer para serviço de hospedagem gratuito.
 * Tenta Catbox.moe primeiro; em caso de falha, tenta 0x0.st.
 *
 * @param {Buffer}  buffer            Buffer do arquivo
 * @param {boolean} deleteAfter10Min  Ignorado (Catbox/0x0 não suportam deleção automática)
 * @returns {Promise<string>}         URL pública do arquivo
 */
async function upload(buffer, deleteAfter10Min = false) {
    if (!Buffer.isBuffer(buffer)) throw new Error('Entrada inválida: o dado não é um Buffer.');
    if (buffer.length > MAX_SIZE_BYTES) throw new Error('Arquivo muito grande. O limite é 50 MB.');

    const { ext, mime } = FileTypeDetector.detect(buffer);

    // 1. Catbox.moe (primário)
    try {
        const url = await uploadCatbox(buffer, ext, mime);
        console.log(`[Upload] Catbox.moe: ${url}`);
        return url;
    } catch (err) {
        console.warn(`[Upload] Catbox falhou (${err.message}), tentando 0x0.st...`);
    }

    // 2. 0x0.st (fallback)
    try {
        const url = await upload0x0(buffer, ext, mime);
        console.log(`[Upload] 0x0.st: ${url}`);
        return url;
    } catch (err) {
        throw new Error(`Falha no upload: Catbox e 0x0.st indisponíveis. (${err.message})`);
    }
}

export default upload;
