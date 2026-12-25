import { defineFacet, type Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, requestForm } from "@earendil-works/pi-roam/v1/web";
import { YesNo } from "./contract.ts";

export default defineFacet((_host, self) => {
	requestForm(self, YesNo, YesNoForm);
});

type Props = RequestFormProps<Static<typeof YesNo.input>, Static<typeof YesNo.answer>>;

function YesNoForm({ canAnswer, answer, mine }: Props) {
	if (!canAnswer) return <p>{mine == null ? "" : `${mine.approved ? "Yes" : "No"}. ${mine.note ?? ""}`}</p>;
	return (
		<>
			<button onClick={() => void answer({ approved: true })} type="button">
				Yes
			</button>
			<button onClick={() => void answer({ approved: false })} type="button">
				No
			</button>
		</>
	);
}
