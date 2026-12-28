// The media download of zapo, step for step, over https direct, through an http:// CONNECT proxy and through an https:// one:
// for await over the response, the last 10 bytes kept from the MAC, decrypt, write into a PassThrough, read it all.
import { createCipheriv, createDecipheriv, createHash, createHmac } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as https from "node:https";
import * as net from "node:net";
import { PassThrough } from "node:stream";
import * as tls from "node:tls";

const key = fs.readFileSync("tests/fixtures/server/certs/localhost-key.pem");
const cert = fs.readFileSync("tests/fixtures/server/certs/localhost.pem");
const ca = fs.readFileSync("tests/fixtures/server/certs/ca.pem");

const size = 4 * 1024 * 1024 + 777;
const plain = new Uint8Array(size);
for (let i = 0; i < size; i++) plain[i] = (i * 13 + (i >>> 11) + 5) & 0xff;
const encKey = new Uint8Array(32).fill(7);
const macKey = new Uint8Array(32).fill(9);
const iv = new Uint8Array(16).fill(3);
const cipher = createCipheriv("aes-256-cbc", encKey, iv);
const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);
const body = Buffer.concat([sealed, createHmac("sha256", macKey).update(iv).update(sealed).digest().subarray(0, 10)]);
const sha = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const origin = https.createServer({ key, cert }, (_q, res) => {
  res.writeHead(200, { "content-length": body.length });
  res.end(body);
});

// one CONNECT request, then raw bytes both ways; the same for the plain and the TLS proxy
const tunnel = (c: net.Socket): void => {
  c.on("error", () => {});
  c.once("data", (d: Buffer) => {
    const up = net.connect(Number(String(d).split(" ")[1]!.split(":")[1]), "127.0.0.1", () => {
      c.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      up.pipe(c);
      c.pipe(up);
    });
    up.on("error", () => c.destroy());
    c.on("close", () => up.destroy());
  });
};
const plainProxy = net.createServer(tunnel);
const tlsProxy = tls.createServer({ key, cert }, tunnel);

type Route = "direct" | "http-proxy" | "https-proxy";

// an agent that hands the request a socket already made, as https-proxy-agent does
class GivenAgent extends https.Agent {
  given: tls.TLSSocket;
  constructor(given: tls.TLSSocket) {
    super();
    this.given = given;
  }
  createConnection(_options: any, _callback?: any): any {
    return this.given;
  }
}

function dial(route: Route, proxyPort: number, originPort: number): Promise<tls.TLSSocket> {
  return new Promise<tls.TLSSocket>((done) => {
    const more: any = { servername: "localhost" };
    if (route === "direct") {
      done(tls.connect({ port: originPort, host: "127.0.0.1", ca, servername: "localhost" }));
      return;
    }
    const connectLine = "CONNECT localhost:" + originPort + " HTTP/1.1\r\n\r\n";
    const after = (outer: any): void => {
      // the proxy's reply is read the way https-proxy-agent reads it: 'readable' and read()
      const onReadable = (): void => {
        const reply = outer.read() as Buffer | null;
        if (reply === null) {
          outer.once("readable", onReadable);
          return;
        }
        done(tls.connect({ ...more, socket: outer, ca }));
      };
      outer.once("readable", onReadable);
    };
    if (route === "http-proxy") {
      const outer = net.connect(proxyPort, "127.0.0.1", () => {
        outer.write(connectLine);
      });
      after(outer);
    } else {
      const outer = tls.connect({ port: proxyPort, host: "127.0.0.1", ca, servername: "localhost" }, () => {
        outer.write(connectLine);
      });
      after(outer);
    }
  });
}

async function write(stream: PassThrough, chunk: Uint8Array): Promise<void> {
  if (chunk.byteLength === 0) return;
  // the same memory, typed as a Buffer for the declarations: a view, never a copy
  if (stream.write(Buffer.from(chunk.buffer as ArrayBuffer, chunk.byteOffset, chunk.byteLength))) return;
  await new Promise<void>((resolve, reject) => {
    const onDrain = (): void => {
      stream.off("error", onError);
      resolve();
    };
    const onError = (err: Error): void => {
      stream.off("drain", onDrain);
      reject(err);
    };
    stream.once("drain", onDrain);
    stream.once("error", onError);
  });
}

async function pump(encrypted: http.IncomingMessage, out: PassThrough): Promise<void> {
  const decipher = createDecipheriv("aes-256-cbc", encKey, iv);
  const encHash = createHash("sha256");
  const hmac = createHmac("sha256", macKey);
  const trailingScratch = new Uint8Array(10);
  let trailingLength = 0;
  let index = 0;
  let changed = -1;
  const consume = async (part: Uint8Array): Promise<void> => {
    hmac.update(part);
    const dec = decipher.update(part);
    if (dec.byteLength > 0) await write(out, dec);
  };
  hmac.update(iv);
  for await (const chunk of encrypted) {
    const c = chunk as Buffer;
    const bytes = new Uint8Array(c.buffer, c.byteOffset, c.byteLength);
    const onArrival = sha(bytes);
    encHash.update(bytes);
    const total = trailingLength + bytes.byteLength;
    if (total <= 10) {
      trailingScratch.set(bytes, trailingLength);
      trailingLength = total;
      continue;
    }
    const cipherLength = total - 10;
    const fromTrailing = Math.min(trailingLength, cipherLength);
    if (fromTrailing > 0) await consume(trailingScratch.subarray(0, fromTrailing));
    const fromBytes = cipherLength - fromTrailing;
    if (fromBytes > 0) await consume(bytes.subarray(0, fromBytes));
    if (changed < 0 && sha(bytes) !== onArrival) {
      changed = index;
      console.log("chunk", index, "of length", bytes.byteLength, "changed while it was held");
    }
    const keepFromTrailing = trailingLength - fromTrailing;
    if (keepFromTrailing > 0) trailingScratch.copyWithin(0, fromTrailing, trailingLength);
    trailingScratch.set(bytes.subarray(fromBytes), keepFromTrailing);
    trailingLength = 10;
    index++;
  }
  console.log("body", encHash.digest("hex") === sha(body) ? "ok" : "WRONG");
  console.log("tail", Buffer.from(trailingScratch).equals(body.subarray(body.length - 10)) ? "ok" : "WRONG");
  console.log("mac", hmac.digest().subarray(0, 10).equals(trailingScratch) ? "ok" : "MISMATCH");
  const last = decipher.final();
  if (last.byteLength > 0) await write(out, last);
  out.end();
}

async function readAll(stream: PassThrough): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk as Uint8Array);
  return Buffer.concat(chunks);
}

function download(route: Route, proxyPort: number, originPort: number): Promise<void> {
  return new Promise<void>((done) => {
    dial(route, proxyPort, originPort).then((socket) => {
      const abort = new AbortController();
      const url = "https://localhost:" + originPort + "/media";
      const request = https.request(url, { method: "GET", signal: abort.signal, agent: new GivenAgent(socket) }, (res: http.IncomingMessage) => {
        res.once("close", () => {});
        const out = new PassThrough();
        const pumped = pump(res, out);
        const run = async (): Promise<void> => {
          const got = await readAll(out);
          await pumped;
          console.log(route, "plaintext", got.length, sha(got) === sha(plain) ? "ok" : "WRONG");
          socket.destroy();
          done();
        };
        run().catch((e: unknown) => {
          console.log(route, "failed", String(e));
          done();
        });
      });
      request.on("error", (e: Error) => {
        console.log(route, "request error", e.message);
        done();
      });
      request.end();
    });
  });
}

origin.listen(0, "127.0.0.1", () => {
  const originPort = (origin.address() as { port: number }).port;
  plainProxy.listen(0, "127.0.0.1", () => {
    const plainPort = (plainProxy.address() as { port: number }).port;
    tlsProxy.listen(0, "127.0.0.1", async () => {
      const tlsPort = (tlsProxy.address() as { port: number }).port;
      for (let round = 0; round < 2; round++) {
        await download("direct", 0, originPort);
        await download("http-proxy", plainPort, originPort);
        await download("https-proxy", tlsPort, originPort);
      }
      plainProxy.close();
      tlsProxy.close();
      origin.close();
      process.exit(0);
    });
  });
});
