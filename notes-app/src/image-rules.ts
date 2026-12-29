/** As base64 this stays under D1's 2 MB limit per value. The browser app shrinks images to fit. */
export const MAX_IMAGE = 1_400_000;

const NAME = /^([0-9a-f]{40})\.(?:png|jpg|gif|webp)$/;

/** The id inside an image name such as `<sha>.png`, or null if it is not one of ours. */
export const imageId = (name: string) => NAME.exec(name)?.[1] ?? null;
