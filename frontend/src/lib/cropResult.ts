// Simple in-memory bus so the crop screen can hand a result back to the editor
// without trying to encode large base64 strings through router params.
export type CropResult = {
  uri: string; // data:image/jpeg;base64,... or file uri
  aspect: number;
};

let pending: CropResult | null = null;

export const cropResultBus = {
  set(result: CropResult) {
    pending = result;
  },
  consume(): CropResult | null {
    const r = pending;
    pending = null;
    return r;
  },
};
