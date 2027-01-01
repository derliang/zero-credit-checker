// 申復改判「不以零分計」的科目照樣算在名單與人數裡，只在科目旁加註（使用者 2027-01-01）。
// overturned：['學生id|科目']，由呼叫端依申復紀錄（app/decisionlist.js 的 latestAppeal）算好傳入。
export const appealNote = (overturned, studentId, subject) => (overturned?.includes(`${studentId}|${subject}`) ? '（改判：不以零分計）' : '');
