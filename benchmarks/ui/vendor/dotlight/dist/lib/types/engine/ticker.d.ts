export type FrameCallback = (time: number, dt: number) => void;
/**
 * One requestAnimationFrame loop shared by every animated component.
 * `time` is in seconds; `dt` is clamped to 50 ms so a backgrounded tab doesn't jump.
 */
export declare function onFrame(fn: FrameCallback): () => void;
