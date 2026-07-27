import net from "node:net";

/**
 * Encontra uma porta TCP livre em 127.0.0.1.
 *
 * Abre um servidor temporário com porta 0 (atribuída pelo SO),
 * captura a porta e fecha o servidor antes de retornar.
 *
 * Há uma pequena janela de corrida entre fechar o servidor
 * temporário e iniciar o processo real. Se a porta for ocupada
 * nesse intervalo, o chamador deve tentar novamente.
 */
export async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") {
        const port = address.port;
        server.close(() => resolve(port));
      } else {
        server.close();
        reject(new Error("Não foi possível obter porta livre."));
      }
    });
  });
}

/**
 * Tenta encontrar uma porta livre com até `maxRetries` tentativas.
 * Se a primeira porta for ocupada no intervalo, tenta outra.
 */
export async function findFreePortWithRetry(maxRetries = 3): Promise<number> {
  let lastError: Error | undefined;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const port = await findFreePort();
      // Verificação adicional: tenta bind rápido para reduzir janela de corrida
      const usable = await isPortFree(port);
      if (usable) return port;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError || new Error("Não foi possível encontrar porta livre após várias tentativas.");
}

/**
 * Verifica se uma porta está livre em 127.0.0.1.
 */
export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.on("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => {
      server.close(() => resolve(true));
    });
  });
}
