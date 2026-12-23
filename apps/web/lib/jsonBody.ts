// Cuerpo JSON de una petición como objeto plano. Un JSON `null`, una lista, un primitivo o un cuerpo roto
// se tratan como objeto vacío para que la validación de la ruta responda 4xx en vez de lanzar un TypeError (500).
export async function jsonObject(request: { json(): Promise<unknown> }): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body !== null && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
  } catch {
    return {};
  }
}
