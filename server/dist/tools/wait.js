import { z } from "zod";
import { createErrorResponse } from "../utils/helpers.js";
export const waitToolSchema = {
    value: z
        .union([z.number(), z.string()])
        .describe("Milliseconds to wait (number)"),
    tabId: z.number().optional(),
};
export async function wait({ value, tabId, }) {
    console.error("Wait tool called with:", { value, tabId });
    // Ensure value is provided
    if (value === undefined || value === null) {
        return createErrorResponse("Value is required for wait");
    }
    // Convert string to number if needed
    const timeValue = typeof value === "string" ? parseInt(value, 10) : value;
    if (typeof timeValue !== "number" || isNaN(timeValue) || timeValue <= 0) {
        return createErrorResponse(`Wait requires positive number (milliseconds). Got: ${value}`);
    }
    console.error(`Waiting for ${timeValue}ms on server side...`);
    // Simple server-side wait - no extension communication needed
    await new Promise((resolve) => setTimeout(resolve, timeValue));
    console.error(`Wait completed after ${timeValue}ms`);
    // Return success response
    return {
        content: [
            {
                type: "text",
                text: JSON.stringify({
                    success: true,
                    type: "time",
                    value: timeValue,
                    message: `Successfully waited for ${timeValue}ms`,
                }),
            },
        ],
    };
}
export const waitToolDef = {
    name: "wait",
    description: "Wait for specified time in milliseconds",
    schema: waitToolSchema,
    handler: wait,
};
