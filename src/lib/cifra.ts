import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/** Cifra segredos guardados na base de dados (tokens de integrações) com AES-256-GCM. */
function chave() {
  const s = process.env.CHAVE_CIFRA;
  if (!s || s.length < 16) throw new Error("CHAVE_CIFRA não está definida (mínimo 16 caracteres).");
  return createHash("sha256").update(s).digest();
}

export function cifraConfigurada() {
  return (process.env.CHAVE_CIFRA?.length ?? 0) >= 16;
}

export function cifrar(texto: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv);
  const dados = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), dados.toString("base64url")].join(".");
}

export function decifrar(valor: string) {
  const [v, iv, tag, dados] = valor.split(".");
  if (v !== "v1" || !iv || !tag || !dados) throw new Error("Valor cifrado inválido.");
  const d = createDecipheriv("aes-256-gcm", chave(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(dados, "base64url")), d.final()]).toString("utf8");
}
