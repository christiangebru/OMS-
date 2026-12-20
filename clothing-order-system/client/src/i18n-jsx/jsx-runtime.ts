import * as React from "react/jsx-runtime";
import { localize } from "./localize";

export const Fragment = React.Fragment;
export const jsx = (type: any, props: any, key?: any) => React.jsx(type, localize(type, props, false), key);
export const jsxs = (type: any, props: any, key?: any) => React.jsxs(type, localize(type, props, true), key);
