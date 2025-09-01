#!/usr/bin/env node
import { startServer as startMcpServer } from "./mcp.js";
import httpBridgeServer from "./server.js";
import fs from "fs";
import path from "path";
import os from "os";
import { createServer } from "http";
// Port configuration
const DEFAULT_PORT = 3000;
const PORT_RANGE_START = 3001;
const PORT_RANGE_END = 3010;
// Function to get port file path
function getPortFilePath() {
    const portDir = path.join(os.tmpdir(), "mcpx");
    if (!fs.existsSync(portDir)) {
        fs.mkdirSync(portDir, { recursive: true });
    }
    return path.join(portDir, "server-port.json");
}
// Function to write port info
function writePortInfo(port) {
    const portInfo = {
        port,
        pid: process.pid,
        timestamp: Date.now(),
        status: "running",
    };
    try {
        fs.writeFileSync(getPortFilePath(), JSON.stringify(portInfo, null, 2));
        console.error(`📝 Port info written to: ${getPortFilePath()}`);
    }
    catch (error) {
        console.error("❌ Failed to write port info:", error);
    }
}
// Function to clean up port file on exit
function cleanupPortFile() {
    try {
        const portFilePath = getPortFilePath();
        if (fs.existsSync(portFilePath)) {
            fs.unlinkSync(portFilePath);
            console.error("🧹 Port file cleaned up");
        }
    }
    catch (error) {
        console.error("⚠️ Failed to cleanup port file:", error);
    }
}
// Function to check if port is available
function isPortAvailable(port) {
    return new Promise((resolve) => {
        const testServer = createServer();
        testServer
            .listen(port, () => {
            testServer.close(() => {
                resolve(true);
            });
        })
            .on("error", () => {
            resolve(false);
        });
    });
}
// Function to find available port
async function findAvailablePort() {
    // Try default port first
    if (await isPortAvailable(DEFAULT_PORT)) {
        return DEFAULT_PORT;
    }
    console.error(`⚠️ Port ${DEFAULT_PORT} is occupied, trying fallback ports...`);
    // Try fallback ports
    for (let port = PORT_RANGE_START; port <= PORT_RANGE_END; port++) {
        if (await isPortAvailable(port)) {
            console.error(`✅ Found available port: ${port}`);
            return port;
        }
    }
    throw new Error(`No available ports found in range ${DEFAULT_PORT}, ${PORT_RANGE_START}-${PORT_RANGE_END}`);
}
// Start servers with dynamic port selection
async function startServers() {
    try {
        // Start MCP Server first
        await startMcpServer();
        console.error("🔧 MCP Server started successfully");
        // Find and start HTTP server on available port
        const port = await findAvailablePort();
        httpBridgeServer.listen(port, () => {
            console.error(`🌐 HTTP Bridge Server started on port ${port}`);
            writePortInfo(port);
            // Setup cleanup handlers
            process.on("SIGINT", () => {
                console.error("\n🛑 Received SIGINT, shutting down gracefully...");
                cleanupPortFile();
                process.exit(0);
            });
            process.on("SIGTERM", () => {
                console.error("\n🛑 Received SIGTERM, shutting down gracefully...");
                cleanupPortFile();
                process.exit(0);
            });
            process.on("exit", () => {
                cleanupPortFile();
            });
        });
    }
    catch (error) {
        console.error("❌ Failed to start servers:", error);
        process.exit(1);
    }
}
// Start the application
startServers();
