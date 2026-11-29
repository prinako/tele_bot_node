// Field limits agreed in task 11 (docs/codebase-analysis-tasks.md). The backend
// enforces them (backend/src/utils/validation.js); keep these numbers equal.
// The bot checks them as the user types only so it can ask again in Portuguese
// immediately, instead of failing with a generic error at the end of a flow.
export const LIMITS = { title: 100, pix: 140 };

// Characters as people count them (an emoji counts once), like the backend.
export const characters = (text) => Array.from(String(text ?? "")).length;
