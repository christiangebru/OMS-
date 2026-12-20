import * as React from "react/jsx-dev-runtime";
import { localize } from "./localize";

export const Fragment = React.Fragment;
export const jsxDEV = (type: any, props: any, key: any, isStatic: boolean, source?: any, self?: any) =>
  (React as any).jsxDEV(type, localize(type, props, isStatic), key, isStatic, source, self);
