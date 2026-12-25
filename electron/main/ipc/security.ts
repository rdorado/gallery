import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { ipcMain } from 'electron';

/**
 * Verifies that an IPC event originated from a trusted application frame
 * (`file://` local bundle or explicitly configured `ELECTRON_RENDERER_URL`).
 */
export function isTrustedIpcSenderUrl(
  senderUrl: string | undefined | null,
  devRendererUrl: string | undefined = process.env.ELECTRON_RENDERER_URL
): boolean {
  if (!senderUrl || typeof senderUrl !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(senderUrl);
    if (parsed.protocol === 'file:') {
      return true;
    }
    if (devRendererUrl) {
      const devParsed = new URL(devRendererUrl);
      if (parsed.origin === devParsed.origin) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function assertTrustedIpcSender(event: IpcMainEvent | IpcMainInvokeEvent): void {
  const frameUrl = event.senderFrame?.url || event.sender?.getURL?.();
  if (!isTrustedIpcSenderUrl(frameUrl)) {
    throw new Error('Unauthorized IPC sender origin');
  }
}

export function handleTrustedIpc<TArgs extends unknown[], TResult>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: TArgs) => TResult | Promise<TResult>
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedIpcSender(event);
    return handler(event, ...(args as TArgs));
  });
}

export function onTrustedIpc<TArgs extends unknown[]>(
  channel: string,
  listener: (event: IpcMainEvent, ...args: TArgs) => void
): void {
  ipcMain.on(channel, (event, ...args) => {
    try {
      assertTrustedIpcSender(event);
    } catch {
      return;
    }
    listener(event, ...(args as TArgs));
  });
}
