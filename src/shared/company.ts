/** Facts about the company. The admin fills these in under Settings. Anything left empty stays off the website, so nothing made up is ever shown. */
export interface Company {
  founded: string; objective: string; announcement: string; story: string; supportHours: string;
  /** With country code and no plus sign or spaces. */ whatsapp: string;
  dispatchWithin: string; deliveredWithin: string; returnWithin: string; refundWithin: string; repairNote: string;
  grievanceName: string; grievanceEmail: string; grievancePhone: string;
}
export const COMPANY: Company = {
  founded: "", objective: "We want everyone who starts building a robot to finish it. So we sell chassis, wheels and motors that fit each other, as a full kit or one part at a time.",
  announcement: "", story: "", supportHours: "", whatsapp: "", dispatchWithin: "", deliveredWithin: "", returnWithin: "", refundWithin: "", repairNote: "", grievanceName: "", grievanceEmail: "", grievancePhone: "",
};
