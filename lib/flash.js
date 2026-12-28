export function suportaLanterna(trilha) {
  try {
    return trilha?.getCapabilities?.()?.torch === true && typeof trilha.applyConstraints === 'function'
  } catch {
    return false
  }
}

export async function iluminar(trilha, ligar) {
  let limite
  try {
    // Algumas câmeras anunciam suporte, mas não respondem à mudança.
    const aplicar = trilha.applyConstraints({ advanced: [{ torch: ligar }] })
    return await Promise.race([
      aplicar.then(() => true),
      new Promise((resolve) => { limite = setTimeout(() => resolve(false), 1000) })
    ])
  } catch {
    return false
  } finally {
    clearTimeout(limite)
  }
}

export function escuro(pixels) {
  let soma = 0
  for (let i = 0; i < pixels.length; i += 4) {
    soma += 299 * pixels[i] + 587 * pixels[i + 1] + 114 * pixels[i + 2]
  }
  // Luminância média abaixo de 85 na escala de 0 a 255.
  return soma < 85 * 1000 * (pixels.length / 4)
}

function quadroEscuro(video) {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext('2d')
    ctx.drawImage(video, 0, 0, 32, 32)
    return escuro(ctx.getImageData(0, 0, 32, 32).data)
  } catch {
    return false
  }
}

export async function flashAutomatico(trilha, video, capturar) {
  if (!suportaLanterna(trilha) || !quadroEscuro(video)) return capturar(video)
  try {
    if (await iluminar(trilha, true)) {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return capturar(video)
  } finally {
    await iluminar(trilha, false)
  }
}
