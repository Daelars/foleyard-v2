export interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    age: number;
    readonly life: number;
    readonly css: string;
    readonly size: number;
}
/** Square embers that drift upward and fade. */
export declare class Particles {
    private readonly max;
    private list;
    constructor(max?: number);
    get count(): number;
    emit(p: Omit<Particle, 'age'>): boolean;
    /** `lift` is upward acceleration in px/s². */
    step(dt: number, lift?: number, drag?: number): void;
    draw(ctx: CanvasRenderingContext2D): void;
    /** Grow `r` (CSS px) to cover every live particle. */
    extend(r: {
        x: number;
        y: number;
        w: number;
        h: number;
    }): void;
    clear(): void;
}
