// Input bus: editor → crop screen (avoids 5MB base64 in route params).
export type CropInput = {
  photoUri: string;
  photoAspect: number;
  frameAspect: number;
};

let pending: CropInput | null = null;

export const cropInputBus = {
  set(v: CropInput) {
    pending = v;
  },
  read(): CropInput | null {
    return pending;
  },
  clear() {
    pending = null;
  },
};
