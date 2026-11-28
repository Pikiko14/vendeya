import { BufferJSON, initAuthCreds, proto, type AuthenticationCreds, type AuthenticationState, type SignalDataTypeMap } from '@whiskeysockets/baileys';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SessionCipher } from './security';

/**
 * Estado de autenticación de Baileys CIFRADO en disco (AES-256-GCM). Equivalente a
 * useMultiFileAuthState pero sin dejar llaves de sesión en texto plano.
 */
export async function useEncryptedAuthState(dir: string, cipher: SessionCipher): Promise<{ state: AuthenticationState; saveCreds: () => Promise<void> }> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = (name: string) => join(dir, `${name.replace(/\//g, '__').replace(/:/g, '-')}.enc`);

  const read = async (name: string) => {
    try {
      const raw = await readFile(file(name));
      return JSON.parse(cipher.decrypt(raw), BufferJSON.reviver);
    } catch {
      return null;
    }
  };
  const write = async (name: string, data: unknown) => {
    await writeFile(file(name), cipher.encrypt(JSON.stringify(data, BufferJSON.replacer)), { mode: 0o600 });
  };
  const remove = async (name: string) => {
    await rm(file(name), { force: true });
  };

  const creds: AuthenticationCreds = (await read('creds')) ?? initAuthCreds();
  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const data: { [id: string]: SignalDataTypeMap[T] } = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await read(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) value = proto.Message.AppStateSyncKeyData.fromObject(value);
              data[id] = value;
            }),
          );
          return data;
        },
        set: async (data: Record<string, Record<string, unknown>>) => {
          const tasks: Promise<void>[] = [];
          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              tasks.push(value ? write(`${category}-${id}`, value) : remove(`${category}-${id}`));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => write('creds', creds),
  };
}

export async function hasCreds(dir: string) {
  try {
    await readFile(join(dir, 'creds.enc'));
    return true;
  } catch {
    return false;
  }
}
