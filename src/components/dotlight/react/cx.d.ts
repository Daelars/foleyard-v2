import type { CSSProperties } from 'react';
import { type ColorValue } from '../tokens';
/** Join class names, skipping falsy ones. */
export declare function cx(...parts: (string | false | null | undefined)[]): string;
/** Set `--dl-c` (and an rgb triplet for translucent tints) from a colour prop. */
export declare function colorVars(color: ColorValue | undefined, style?: CSSProperties): CSSProperties | undefined;
