import { z } from "zod";
export declare const snapshotToolSchema: {
    tabId: z.ZodOptional<z.ZodNumber>;
};
export declare function takeSnapshot({ tabId }: {
    tabId?: number;
}): Promise<any>;
export declare const snapshotToolDef: {
    name: string;
    description: string;
    schema: {
        tabId: z.ZodOptional<z.ZodNumber>;
    };
    handler: typeof takeSnapshot;
};
//# sourceMappingURL=snapshot.d.ts.map