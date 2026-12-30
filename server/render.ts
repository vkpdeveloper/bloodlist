import { readFileSync } from "node:fs";
import { join } from "node:path";

const site = new WebAssembly.Module(
  readFileSync(join(process.cwd(), "server/site.wasm")),
);

interface Renderer extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  blood_alloc(size: number, alignment: number): number;
  render(
    input: number,
    length: number,
    output: number,
    capacity: number,
  ): number;
}

export function render(data: string) {
  // Each request owns its linear memory. Only the compiled code is shared.
  const wasm = new WebAssembly.Instance(site).exports as Renderer;
  const input = Buffer.from(data);
  const ptr = wasm.blood_alloc(input.length, 16);
  new Uint8Array(wasm.memory.buffer, ptr, input.length).set(input);
  let capacity = 65536;
  for (;;) {
    const out = wasm.blood_alloc(capacity, 16);
    const size = wasm.render(ptr, input.length, out, capacity);
    if (!size) throw new Error("Blood could not render this page");
    if (size <= capacity)
      return Buffer.from(wasm.memory.buffer, out, size).toString();
    capacity = size;
  }
}
