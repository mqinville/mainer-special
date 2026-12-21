/** Python's ValueError equivalent: integrity violations fail closed with plain-English messages. */
export class ValueError extends Error {
	override name = "ValueError";
}

/** A source download failed (HTTP status, network, timeout or size cap). */
export class SourceFetchError extends Error {
	override name = "SourceFetchError";
	constructor(
		message: string,
		readonly url: string,
		readonly status: number | null = null,
	) {
		super(message);
	}
}

/** First `n` characters of an error's message, like Python's `str(exc)[:n]`. */
export function errorText(error: unknown, n: number): string {
	const text = error instanceof Error ? error.message : String(error);
	return text.slice(0, n);
}

/** Python's `f"{type(exc).__name__}: {exc}"`. */
export function typedErrorText(error: unknown, n: number): string {
	const name = error instanceof Error ? error.name : "Error";
	const text = error instanceof Error ? error.message : String(error);
	return `${name}: ${text}`.slice(0, n);
}

/** Errors the legacy handlers caught as `ValueError`/`URLError`/`TimeoutError`/`UnicodeDecodeError`
 * (JSON decode errors are ValueErrors in Python). */
export function isSourceOrValueError(error: unknown): boolean {
	return error instanceof ValueError || error instanceof SourceFetchError || error instanceof SyntaxError;
}
