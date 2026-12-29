/** Achica una foto en el navegador antes de subirla (las del celu pesan 3 a 8 MB). */
export async function shrinkImage(file: Blob, max: number, quality = 0.82): Promise<Blob> {
    const url = URL.createObjectURL(file)
    try {
        const img = new Image()
        img.src = url
        // El navegador aplica solo la rotación que guardó la cámara.
        await img.decode().catch(() => { throw new Error('No pude leer esa imagen. Probá con una foto JPG o PNG.') })
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const ctx = canvas.getContext('2d')!
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        return await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('No pude procesar la foto.')), 'image/jpeg', quality))
    } finally {
        URL.revokeObjectURL(url)
    }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result))
        r.onerror = () => reject(new Error('No pude leer la foto.'))
        r.readAsDataURL(blob)
    })
}
