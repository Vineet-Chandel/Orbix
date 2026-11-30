export type AccountChoiceValue = "personal" | "partner" | "club" | "educator";
export function parseAccountChoice(value: string | null): AccountChoiceValue {
    return value === "partner" || value === "club" || value === "educator" ? value : "personal";
}

export function authParams(current: URLSearchParams, choice: AccountChoiceValue, view?: string) {
    const next = new URLSearchParams(current);
    next.set("tab", choice);
    next.delete("error");
    if (view) next.set("view", view);
    else next.delete("view");
    return next;
}

export type PartnerRegistrationType = Extract<AccountChoiceValue, "club" | "educator">;

export function getPartnerRegistrationIntro(choice: AccountChoiceValue, accepted: unknown): PartnerRegistrationType | null {
    return (choice === "club" || choice === "educator") && choice !== accepted ? choice : null;
}
