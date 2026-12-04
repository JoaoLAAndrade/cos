// Georgia statutory lien waiver forms: the words of the law. Do not "improve" them.
// The only source of this text in the app; spec §8 holds the same words and
// ga-forms.test.ts compares the two.
//
// Law: O.C.G.A. § 44-14-366, subsections (d) interim and (e) final, in force since
// 01/01/2021.
//   Official source: Georgia SB 315 (2020) "As Passed"
//     https://gov.georgia.gov/document/2020-signed-legislation/sb-315/download
//     https://www.legis.ga.gov/api/legislation/document/20192020/188623
//   In that PDF, struck-through words are repealed and underlined words are added.
//   Copying its plain text keeps the struck words: read the pages.
//   SB 143 (2021) amends only paragraph (g)(2), not these two forms:
//     https://gov.georgia.gov/document/2021-signed-legislation/sb-143/download
//   Consolidated section (current as of 03/28/2024; that page omits the NOTICE):
//     https://codes.findlaw.com/ga/title-44-property/ga-code-sect-44-14-366/
//
// {tokens} are the blanks of the form (see fill.ts). The law asks for at least
// 12 point type; it does not require boldface capital letters.

export const GA_FORM_TEXT_VERSION = "ga-44-14-366-2021";

export const GA_INTERIM_TITLE = "WAIVER AND RELEASE OF LIEN AND PAYMENT BOND RIGHTS UPON INTERIM PAYMENT";
export const GA_FINAL_TITLE = "WAIVER AND RELEASE OF LIEN AND PAYMENT BOND RIGHTS UPON FINAL PAYMENT";

const OPENING = [
  "STATE OF GEORGIA",
  "COUNTY OF {signCounty}",
  "THE UNDERSIGNED MECHANIC AND/OR MATERIALMAN HAS BEEN EMPLOYED BY {contractorName} (NAME OF CONTRACTOR) TO FURNISH {workDescription} (DESCRIBE MATERIALS AND/OR LABOR) FOR THE CONSTRUCTION OF IMPROVEMENTS KNOWN AS {projectTitle} (TITLE OF THE PROJECT OR BUILDING) WHICH IS LOCATED IN THE CITY OF {city}, COUNTY OF {propertyCounty}, AND IS OWNED BY {ownerName} (NAME OF OWNER) AND MORE PARTICULARLY DESCRIBED AS FOLLOWS:",
  "{propertyDescription}",
  "(DESCRIBE THE PROPERTY UPON WHICH THE IMPROVEMENTS WERE MADE BY USING EITHER A METES AND BOUNDS DESCRIPTION, THE LAND LOT DISTRICT, BLOCK AND LOT NUMBER, OR STREET ADDRESS OF THE PROJECT.)",
] as const;

/** The line the signature is drawn above. */
export const GA_SEAL_PARAGRAPH = "__________________ (SEAL)";

const CLOSING = [
  "GIVEN UNDER HAND AND SEAL THIS {day} DAY OF {month}, {year}.",
  GA_SEAL_PARAGRAPH,
  "{signer}",
  "_______________________",
  "(WITNESS)",
  "{signerAddress}",
  "(ADDRESS)",
] as const;

export const GA_INTERIM_BODY: readonly string[] = [
  ...OPENING,
  "UPON THE RECEIPT OF THE SUM OF {sum}, THE MECHANIC AND/OR MATERIALMAN WAIVES AND RELEASES ANY AND ALL LIENS OR CLAIMS OF LIENS IT HAS UPON THE FOREGOING DESCRIBED PROPERTY OR ANY RIGHTS AGAINST ANY LABOR AND/OR MATERIAL BOND THROUGH THE DATE OF {throughDate} (DATE) AND EXCEPTING THOSE RIGHTS AND LIENS THAT THE MECHANIC AND/OR MATERIALMAN MIGHT HAVE IN ANY RETAINED AMOUNTS, ON ACCOUNT OF LABOR OR MATERIALS, OR BOTH, FURNISHED BY THE UNDERSIGNED TO OR ON ACCOUNT OF SAID CONTRACTOR FOR SAID BUILDING OR PREMISES.",
  ...CLOSING,
];

export const GA_FINAL_BODY: readonly string[] = [
  ...OPENING,
  "UPON THE RECEIPT OF THE SUM OF {sum}, THE MECHANIC AND/OR MATERIALMAN WAIVES AND RELEASES ANY AND ALL LIENS OR CLAIMS OF LIENS IT HAS UPON THE FOREGOING DESCRIBED PROPERTY OR ANY RIGHTS AGAINST ANY LABOR AND/OR MATERIAL BOND ON ACCOUNT OF LABOR OR MATERIALS, OR BOTH, FURNISHED BY THE UNDERSIGNED TO OR ON ACCOUNT OF SAID CONTRACTOR FOR SAID PROPERTY.",
  ...CLOSING,
];

/** Same words in both forms. A waiver without it is void. */
export const GA_NOTICE =
  "NOTICE: WHEN YOU EXECUTE AND SUBMIT THIS DOCUMENT, YOU SHALL BE CONCLUSIVELY DEEMED TO HAVE WAIVED AND RELEASED ANY AND ALL LIENS AND CLAIMS OF LIENS UPON THE FOREGOING DESCRIBED PROPERTY AND ANY RIGHTS REGARDING ANY LABOR OR MATERIAL BOND REGARDING THE SAID PROPERTY TO THE EXTENT (AND ONLY TO THE EXTENT) SET FORTH ABOVE, EVEN IF YOU HAVE NOT ACTUALLY RECEIVED SUCH PAYMENT, 90 DAYS AFTER THE DATE STATED ABOVE UNLESS YOU FILE AN AFFIDAVIT OF NONPAYMENT PRIOR TO THE EXPIRATION OF SUCH 90 DAY PERIOD. THE FAILURE TO INCLUDE THIS NOTICE LANGUAGE ON THE FORM SHALL RENDER THE FORM UNENFORCEABLE AND INVALID AS A WAIVER AND RELEASE UNDER O.C.G.A. § 44-14-366.";
