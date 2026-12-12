// Fast pacing for testing. Set here because `VAR=2 command` does not work in the Windows shell.
process.env.LEAD_SECONDS = "2";
await import("./server.js");
