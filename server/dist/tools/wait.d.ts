import { z } from "zod";
export declare const waitToolSchema: {
    value: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
    tabId: z.ZodOptional<z.ZodNumber>;
};
export declare function wait({ value, tabId, }: {
    value: number | string;
    tabId?: number;
}): Promise<any>;
export declare const waitToolDef: {
    name: string;
    description: string;
    schema: {
        value: z.ZodUnion<[z.ZodNumber, z.ZodString]>;
        tabId: z.ZodOptional<z.ZodNumber>;
    };
    handler: typeof wait;
};
//# sourceMappingURL=wait.d.ts.map