import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { L10_MINIMUMS } from "#/lib/research";

/** "At least N of 10" historical L10 hit filter. */
export function MinimumSelect({
	id,
	value,
	onChange,
}: {
	id: string;
	value: number;
	onChange: (value: number) => void;
}) {
	return (
		<div className="inline-flex items-center gap-2">
			<Label htmlFor={id} className="text-[13px] font-normal text-soft-foreground">
				At least
			</Label>
			<Select value={String(value)} onValueChange={(next) => onChange(Number(next))}>
				<SelectTrigger id={id} aria-label="Minimum historical L10 hits" className="min-h-11 bg-card dark:bg-card">
					<SelectValue>{value} of 10</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{L10_MINIMUMS.map((n) => (
						<SelectItem key={n} value={String(n)}>
							{n} of 10
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}
