import fc from "fast-check";

// Every property test imports this file so that all runs use at least 100 iterations.
fc.configureGlobal({ numRuns: 100 });

export { fc };
