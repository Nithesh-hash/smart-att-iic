/**
 * In-Browser Attendance Processing Engine
 * Powered by ExcelJS and JSZip
 * Fully functional offline and on Firebase Hosting (Spark Plan) without Cloud Functions.
 */

import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import defaultSchoolsConfig from '../config/schools.json';

export { defaultSchoolsConfig };

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_MAP = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11
};

function getBaseFilename(filename) {
  if (!filename) return '';
  const clean = filename.split(/[/\\]/).pop() || '';
  const dotIdx = clean.lastIndexOf('.');
  return dotIdx > 0 ? clean.substring(0, dotIdx) : clean;
}

const MONTH_REGEX_PART = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

function formatDateParts(day, monthIdx, year) {
  let y = year;
  if (y < 100) y += 2000;
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  const dd = String(day).padStart(2, '0');
  const mm = String(monthIdx + 1).padStart(2, '0');
  return {
    formatted: `${dd} ${MONTH_NAMES[monthIdx]} ${y}`,
    iso: `${y}-${mm}-${dd}`
  };
}

/**
 * Normalizes any recognized date string to "DD Mon YYYY" (e.g., "07 Oct 2026")
 */
export function normalizeDate(rawStr) {
  if (!rawStr) return { formatted: '', iso: '' };

  if (rawStr instanceof Date && !isNaN(rawStr.getTime())) {
    const res = formatDateParts(rawStr.getUTCDate(), rawStr.getUTCMonth(), rawStr.getUTCFullYear());
    if (res) return res;
  }

  const str = String(rawStr).trim();
  const defaultYear = new Date().getFullYear();

  // 1a. "DD Mon YYYY" / "DD Month YYYY" / "Month DD YYYY"
  const wordMatch = str.match(/(?:^|[_\s\-\/,|:\.(])(\d{1,2})(?:st|nd|rd|th)?[\s\-_]+([A-Za-z]{3,9})[\s\-_,]+(\d{2,4})(?:$|[_\s\-\/,|:\.)])/i) ||
                    str.match(/(?:^|[_\s\-\/,|:\.(])([A-Za-z]{3,9})[\s\-_]+(\d{1,2})(?:st|nd|rd|th)?[\s\-_,]+(\d{2,4})(?:$|[_\s\-\/,|:\.)])/i);

  if (wordMatch) {
    let day, monthStr, yearStr;
    if (isNaN(parseInt(wordMatch[1], 10))) {
      monthStr = wordMatch[1].toLowerCase();
      day = parseInt(wordMatch[2], 10);
      yearStr = wordMatch[3];
    } else {
      day = parseInt(wordMatch[1], 10);
      monthStr = wordMatch[2].toLowerCase();
      yearStr = wordMatch[3];
    }

    if (MONTH_MAP[monthStr] !== undefined) {
      const res = formatDateParts(day, MONTH_MAP[monthStr], parseInt(yearStr, 10));
      if (res) return res;
    }
  }

  // 1b. "DDth December" / "December 12th" (month name without explicit year)
  const wordNoYearRegex1 = new RegExp(`(?:^|[_\\s\\-\\/,|:\\.(])(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-_]+(${MONTH_REGEX_PART})(?:$|[\\s\\-_\\/,|:\\.)])`, 'i');
  const wordNoYearRegex2 = new RegExp(`(?:^|[_\\s\\-\\/,|:\\.(])(${MONTH_REGEX_PART})[\\s\\-_]+(\\d{1,2})(?:st|nd|rd|th)?(?:$|[\\s\\-_\\/,|:\\.)])`, 'i');
  const wordNoYearMatch = str.match(wordNoYearRegex1) || str.match(wordNoYearRegex2);

  if (wordNoYearMatch) {
    let day, monthStr;
    if (isNaN(parseInt(wordNoYearMatch[1], 10))) {
      monthStr = wordNoYearMatch[1].toLowerCase();
      day = parseInt(wordNoYearMatch[2], 10);
    } else {
      day = parseInt(wordNoYearMatch[1], 10);
      monthStr = wordNoYearMatch[2].toLowerCase();
    }
    if (MONTH_MAP[monthStr] !== undefined) {
      const res = formatDateParts(day, MONTH_MAP[monthStr], defaultYear);
      if (res) return res;
    }
  }

  // 2a. Numeric dates: DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY, or DD-MM-YY
  const numMatch = str.match(/(?:^|[_\s\-\/,|:\.(])(\d{1,2})[\.\-\/](\d{1,2})[\.\-\/](\d{2,4})(?:$|[_\s\-\/,|:\.)])/);
  if (numMatch) {
    let day = parseInt(numMatch[1], 10);
    let month = parseInt(numMatch[2], 10);
    const year = parseInt(numMatch[3], 10);

    if (month > 12 && day <= 12) {
      const temp = day;
      day = month;
      month = temp;
    }

    const res = formatDateParts(day, month - 1, year);
    if (res) return res;
  }

  // 2b. Space-separated numeric dates: "11 12 26" or "11 12 2026"
  const spaceNumMatch = str.match(/(?:^|[_\s\-\/,|:\.(])(\d{1,2})\s+(\d{1,2})\s+(\d{2,4})(?:$|[_\s\-\/,|:\.)])/);
  if (spaceNumMatch) {
    let day = parseInt(spaceNumMatch[1], 10);
    let month = parseInt(spaceNumMatch[2], 10);
    let year = parseInt(spaceNumMatch[3], 10);
    if (year < 100) year += 2000;

    if (month > 12 && day <= 12) {
      const temp = day;
      day = month;
      month = temp;
    }

    if (year >= 2020 && year <= 2099) {
      const res = formatDateParts(day, month - 1, year);
      if (res) return res;
    }
  }

  // 3. ISO format: YYYY-MM-DD
  const isoMatch = str.match(/(?:^|[_\s\-\/,|:\.(])(\d{4})[\.\-\/](\d{1,2})[\.\-\/](\d{1,2})(?:$|[_\s\-\/,|:\.)])/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    const res = formatDateParts(day, month - 1, year);
    if (res) return res;
  }

  return { formatted: str, iso: '' };
}

function parseTimePiece(timeStr) {
  if (!timeStr) return null;
  const cleaned = timeStr.trim().replace(/\.+$/, '').toUpperCase();

  const ampmMatch = cleaned.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM)?$/);
  if (ampmMatch) {
    let hours = parseInt(ampmMatch[1], 10);
    const minutes = ampmMatch[2] ? parseInt(ampmMatch[2], 10) : 0;
    const modifier = ampmMatch[3];

    if (hours > 23 || minutes > 59) return null;
    if (modifier && (hours < 1 || hours > 12)) return null;

    if (modifier === 'PM' && hours < 12) hours += 12;
    if (modifier === 'AM' && hours === 12) hours = 0;

    const minutesTotal = hours * 60 + minutes;

    let displayHours = hours % 12;
    if (displayHours === 0) displayHours = 12;
    const displayMod = hours >= 12 ? 'PM' : 'AM';
    const displayMin = String(minutes).padStart(2, '0');

    return {
      minutesTotal,
      display: `${displayHours}:${displayMin} ${displayMod}`
    };
  }

  return null;
}

/**
 * Normalizes time ranges into "H:MM AM/PM – H:MM AM/PM" (e.g. "2:00 PM – 7:20 PM")
 */
export function normalizeTime(rawStr) {
  if (!rawStr) return { formatted: '', startMinutes: 0 };
  const str = String(rawStr).trim();

  const rangeMatch = str.match(/(\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?)\s*(?:to|-|–|until)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?)/i);
  if (rangeMatch) {
    let startPart = rangeMatch[1].trim();
    let endPart = rangeMatch[2].trim();

    const endHasAmPm = /(AM|PM)/i.test(endPart);
    const startHasAmPm = /(AM|PM)/i.test(startPart);
    if (endHasAmPm && !startHasAmPm) {
      const endModifier = endPart.match(/(AM|PM)/i)[1].toUpperCase();
      const sHour = parseInt(startPart.split(/[:.]/)[0], 10);
      const eHour = parseInt(endPart.split(/[:.]/)[0], 10);

      if (endModifier === 'PM' && sHour > eHour) {
        startPart += ' AM';
      } else {
        startPart += ' ' + endModifier;
      }
    }

    const t1 = parseTimePiece(startPart);
    const t2 = parseTimePiece(endPart);

    if (t1 && t2) {
      return {
        formatted: `${t1.display} – ${t2.display}`,
        startMinutes: t1.minutesTotal
      };
    }
  }

  // "from 3." / "from 3 pm" / "from 10:30 AM"
  const fromMatch = str.match(/^(?:from\s+)?(\d{1,2}(?:[:.]\d{2})?)\s*(AM|PM)?\.?$/i);
  if (fromMatch) {
    let pieceStr = fromMatch[1];
    let mod = fromMatch[2];
    if (!mod && /^from\s+/i.test(str)) {
      const h = parseInt(pieceStr.split(/[:.]/)[0], 10);
      if (h >= 1 && h <= 7) mod = 'PM';
      else if (h >= 8 && h <= 11) mod = 'AM';
    }
    const singleFrom = parseTimePiece(mod ? `${pieceStr} ${mod}` : pieceStr);
    if (singleFrom) {
      return {
        formatted: singleFrom.display,
        startMinutes: singleFrom.minutesTotal
      };
    }
  }

  const single = parseTimePiece(str);
  if (single) {
    return {
      formatted: single.display,
      startMinutes: single.minutesTotal
    };
  }

  return { formatted: str, startMinutes: 0 };
}

function stripDatesAndTimes(text) {
  if (!text) return '';
  return String(text)
    .replace(new RegExp(`(?:^|[_\\s\\-\\/,|:\\.(])\\d{1,2}(?:st|nd|rd|th)?[\\s\\-_]+${MONTH_REGEX_PART}(?:[\\s\\-_,]+\\d{2,4})?(?=$|[_\\s\\-\\/,|:\\.)])`, 'ig'), ' ')
    .replace(new RegExp(`(?:^|[_\\s\\-\\/,|:\\.(])${MONTH_REGEX_PART}[\\s\\-_]+\\d{1,2}(?:st|nd|rd|th)?(?:[\\s\\-_,]+\\d{2,4})?(?=$|[_\\s\\-\\/,|:\\.)])`, 'ig'), ' ')
    .replace(/(?:^|[_\s\-\/,|:\.(])\d{1,2}[\.\-\/]\d{1,2}[\.\-\/]\d{2,4}(?=$|[_\s\-\/,|:\.)])/g, ' ')
    .replace(/(?:^|[_\s\-\/,|:\.(])\d{1,2}\s+\d{1,2}\s+\d{2,4}(?=$|[_\s\-\/,|:\.)])/g, ' ')
    .replace(/(?:^|[_\s\-\/,|:\.(])\d{4}[\.\-\/]\d{1,2}[\.\-\/]\d{1,2}(?=$|[_\s\-\/,|:\.)])/g, ' ')
    .replace(/\b\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?\s*(?:to|-|–|until)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)\b/ig, ' ')
    .replace(/\bfrom\s+\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?\.?(?=\s|$|[),])/ig, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[_\-\s|:()]+|[_\-\s|:()]+$/g, '')
    .trim();
}

export function extractEventMetadata(cellsOrText, filename = '') {
  const combined = Array.isArray(cellsOrText) ? cellsOrText.filter(Boolean).join(' | ') : String(cellsOrText || '');

  let eventName = '';
  let rawDate = '';
  let rawTime = '';

  const parts = combined.split('|').map(p => p.trim());
  const remainingParts = [];

  const timeRangeRegex = /\b\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?\s*(?:to|-|–|until)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)\b/i;
  const fromTimeRegex = /\bfrom\s+\d{1,2}(?:[:.]\d{2})?\s*(?:AM|PM)?\.?(?=\s|$|[),])/i;

  for (const part of parts) {
    if (/^Venue\s*:/i.test(part)) {
      continue;
    }

    let workingPart = part;

    const datePrefixMatch = workingPart.match(/^(?:Date|Dated)\s*[:\-]?\s*(.+)$/i);
    if (datePrefixMatch) {
      rawDate = datePrefixMatch[1].trim();
      continue;
    }

    const extractedDate = normalizeDate(workingPart);
    if (extractedDate.iso && !rawDate) {
      rawDate = extractedDate.formatted;
      workingPart = stripDatesAndTimes(workingPart);
    }

    const timePrefixMatch = workingPart.match(/^(?:Time|Timings)\s*[:\-]?\s*(.+)$/i);
    if (timePrefixMatch) {
      rawTime = timePrefixMatch[1].trim();
      continue;
    }

    const timeMatch = workingPart.match(timeRangeRegex) || workingPart.match(fromTimeRegex);
    if (timeMatch && !rawTime) {
      rawTime = timeMatch[0].trim();
      workingPart = workingPart.replace(timeMatch[0], ' ').replace(/\(\s*\)/g, ' ').trim();
    }

    const cleanedText = workingPart.replace(/^[_\-\s|:]+|[_\-\s|:]+$/g, '');
    if (cleanedText && !eventName) {
      eventName = cleanedText;
    } else if (cleanedText) {
      remainingParts.push(cleanedText);
    }
  }

  if (!eventName && remainingParts.length > 0) {
    eventName = remainingParts[0];
  }

  const baseFilename = getBaseFilename(filename);

  if (!rawDate && baseFilename) {
    const fnDate = normalizeDate(baseFilename);
    if (fnDate.iso) {
      rawDate = fnDate.formatted;
    }
  }

  if (!rawTime && baseFilename) {
    const fnTimeMatch = baseFilename.match(timeRangeRegex) || baseFilename.match(fromTimeRegex);
    if (fnTimeMatch) {
      rawTime = fnTimeMatch[0].trim();
    }
  }

  if (!eventName && baseFilename) {
    const cleanFn = stripDatesAndTimes(baseFilename.replace(/[_\-]+/g, ' '));
    eventName = cleanFn || baseFilename.replace(/[_\-]+/g, ' ').trim() || 'Untitled Event';
  }

  const normalizedDateObj = normalizeDate(rawDate);
  const normalizedTimeObj = normalizeTime(rawTime);

  return {
    eventName: eventName.replace(/\s+/g, ' ').trim() || 'Untitled Event',
    eventDate: normalizedDateObj.formatted || rawDate || 'Unknown Date',
    dateIso: normalizedDateObj.iso,
    eventTime: normalizedTimeObj.formatted || rawTime || 'Not Specified',
    startMinutes: normalizedTimeObj.startMinutes
  };
}

const MONTH_ABBREVS = new Set(['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']);
const COURSE_PREFIXES = new Set(['MAT', 'PHY', 'CHY', 'CHE', 'ENG', 'HUM', 'MTH', 'CHM', 'STS', 'EXC', 'FLC', 'ESP', 'FRE', 'GER', 'JAP', 'CSE', 'ECE', 'EEE']);

export function isValidRegNo(value, validBranchesSet = null) {
  if (value === null || value === undefined) return false;
  const str = String(value).trim().toUpperCase();
  if (!/^\d{2}[A-Z]{3}\d{4}$/.test(str)) return false;

  const branch = str.substring(2, 5);
  if (MONTH_ABBREVS.has(branch)) return false;
  if (COURSE_PREFIXES.has(branch)) return false;

  const yr = parseInt(str.substring(0, 2), 10);
  if (isNaN(yr) || yr < 16 || yr > 28) return false;

  if (validBranchesSet && validBranchesSet.size > 0) {
    return validBranchesSet.has(branch);
  }

  return true;
}

export function buildBranchToSchoolMap(customMappings = null) {
  let storedMappings = null;
  if (!customMappings) {
    try {
      const raw = localStorage.getItem('vit_attendance_custom_schools_mapping');
      if (raw) storedMappings = JSON.parse(raw);
    } catch {
      // ignore
    }
  }
  const mergedConfig = { ...defaultSchoolsConfig, ...(storedMappings || {}), ...(customMappings || {}) };
  const branchMap = new Map();

  for (const [school, branches] of Object.entries(mergedConfig)) {
    if (Array.isArray(branches)) {
      for (const branch of branches) {
        branchMap.set(branch.trim().toUpperCase(), school.trim().toUpperCase());
      }
    }
  }

  return { branchMap, mergedConfig };
}

export async function parseExcelBuffer(buffer, filename = '', customMappings = null) {
  const { branchMap, mergedConfig } = buildBranchToSchoolMap(customMappings);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const parsedEvents = [];
  const knownSchools = new Set(Object.keys(mergedConfig).map(s => s.toUpperCase()));

  workbook.eachSheet((worksheet) => {
    const rows = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const values = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        values[colNumber] = cell.text ? cell.text.trim() : (cell.value ? String(cell.value).trim() : '');
      });
      rows.push({ rowNumber, values });
    });

    if (rows.length === 0) return;

    let currentBlock = {
      titleLines: [],
      students: [],
      skippedRows: 0,
      sheetSchoolDiscrepancies: []
    };

    let inStudentSection = false;
    let consecutiveNonStudentRows = 0;

    for (let i = 0; i < rows.length; i++) {
      const { rowNumber, values } = rows[i];
      let regNo = null;
      let regColIndex = -1;

      if (values[2] && isValidRegNo(values[2])) {
        regNo = values[2].trim().toUpperCase();
        regColIndex = 2;
      } else {
        for (let c = 1; c < values.length; c++) {
          if (values[c] && isValidRegNo(values[c])) {
            regNo = values[c].trim().toUpperCase();
            regColIndex = c;
            break;
          }
        }
      }

      if (regNo) {
        inStudentSection = true;
        consecutiveNonStudentRows = 0;

        let sheetSchool = null;
        for (let c = 1; c < values.length; c++) {
          if (c !== regColIndex && values[c]) {
            const valUpper = values[c].toUpperCase();
            if (knownSchools.has(valUpper)) {
              sheetSchool = valUpper;
              break;
            }
          }
        }

        const branchCode = regNo.substring(2, 5);
        const mappedSchool = branchMap.get(branchCode) || 'UNKNOWN_SCHOOL';

        if (sheetSchool && sheetSchool !== mappedSchool) {
          currentBlock.sheetSchoolDiscrepancies.push({
            regNo,
            branchCode,
            sheetSchool,
            mappedSchool
          });
        }

        currentBlock.students.push({
          regNo,
          branchCode,
          mappedSchool,
          rowNumber
        });
      } else {
        const rowText = values.filter(Boolean).join(' ').trim();
        const isHeaderLike = /^(s\.?no|sl\.?no|serial|reg|registration|name|school|dept|programme|sign)/i.test(rowText);

        if (inStudentSection) {
          consecutiveNonStudentRows++;

          const isNewTitle = /^(venue|date|timings?|session|day\s*\d+|workshop|makerspace)/i.test(rowText) ||
                             normalizeDate(rowText).iso !== '' ||
                             normalizeTime(rowText).formatted !== '';

          if (isNewTitle && currentBlock.students.length > 0) {
            parsedEvents.push(finalizeBlock(currentBlock, filename, worksheet.name));
            currentBlock = {
              titleLines: [rowText],
              students: [],
              skippedRows: 0,
              sheetSchoolDiscrepancies: []
            };
            inStudentSection = false;
            consecutiveNonStudentRows = 0;
            continue;
          }

          if (!isHeaderLike && rowText.length > 0) {
            currentBlock.skippedRows++;
          }
        } else {
          if (!isHeaderLike && rowText.length > 0) {
            currentBlock.titleLines.push(values.filter(Boolean));
          }
        }
      }
    }

    if (currentBlock.students.length > 0 || currentBlock.titleLines.length > 0) {
      parsedEvents.push(finalizeBlock(currentBlock, filename, worksheet.name));
    }
  });

  return parsedEvents;
}

function finalizeBlock(block, filename, sheetName) {
  const flatTitleCells = block.titleLines.flatMap(line => (Array.isArray(line) ? line : [line]));
  const metadata = extractEventMetadata(flatTitleCells, filename);

  const seenRegs = new Set();
  const uniqueStudents = [];
  let duplicatesRemoved = 0;

  for (const stu of block.students) {
    if (seenRegs.has(stu.regNo)) {
      duplicatesRemoved++;
    } else {
      seenRegs.add(stu.regNo);
      uniqueStudents.push(stu);
    }
  }

  const unknownBranches = [];
  for (const stu of uniqueStudents) {
    if (stu.mappedSchool === 'UNKNOWN_SCHOOL') {
      if (!unknownBranches.includes(stu.branchCode)) {
        unknownBranches.push(stu.branchCode);
      }
    }
  }

  const sortedRegs = uniqueStudents.map(s => s.regNo).sort();
  const signature = `${metadata.eventName.toLowerCase()}__${metadata.eventDate}__${metadata.eventTime}__${sortedRegs.join(',')}`;

  return {
    id: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    filename,
    sheetName,
    eventName: metadata.eventName,
    eventDate: metadata.eventDate,
    dateIso: metadata.dateIso,
    eventTime: metadata.eventTime,
    startMinutes: metadata.startMinutes,
    students: uniqueStudents,
    totalRowsFound: block.students.length,
    validRowsCount: uniqueStudents.length,
    duplicatesRemoved,
    rowsSkipped: block.skippedRows,
    unknownBranches,
    discrepancies: block.sheetSchoolDiscrepancies,
    signature
  };
}

export function sortRegNumbers(regs) {
  return [...regs].sort((a, b) => {
    const yearA = parseInt(a.substring(0, 2), 10);
    const yearB = parseInt(b.substring(0, 2), 10);
    if (yearA !== yearB) return yearA - yearB;
    return a.localeCompare(b);
  });
}

export function segregateAttendance(events, customMappings = null) {
  const { branchMap } = buildBranchToSchoolMap(customMappings);

  const uniqueEvents = [];
  const duplicateFileWarnings = [];
  const seenSignatures = new Map();

  for (const ev of events) {
    if (seenSignatures.has(ev.signature)) {
      const originalFile = seenSignatures.get(ev.signature);
      duplicateFileWarnings.push(
        `Duplicate file detected: "${ev.filename}" has identical event and student list as "${originalFile}" and was skipped.`
      );
    } else {
      seenSignatures.set(ev.signature, ev.filename);
      uniqueEvents.push(ev);
    }
  }

  uniqueEvents.sort((a, b) => {
    const dateA = a.dateIso || '9999-99-99';
    const dateB = b.dateIso || '9999-99-99';
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    if (a.startMinutes !== b.startMinutes) return (a.startMinutes || 0) - (b.startMinutes || 0);
    return a.eventName.localeCompare(b.eventName);
  });

  let firstDateStr = 'Unknown';
  let lastDateStr = 'Unknown';
  let firstDateIso = '';
  let lastDateIso = '';

  const eventsWithDates = uniqueEvents.filter(e => e.dateIso);
  if (eventsWithDates.length > 0) {
    firstDateStr = eventsWithDates[0].eventDate;
    firstDateIso = eventsWithDates[0].dateIso;
    lastDateStr = eventsWithDates[eventsWithDates.length - 1].eventDate;
    lastDateIso = eventsWithDates[eventsWithDates.length - 1].dateIso;
  } else if (uniqueEvents.length > 0) {
    firstDateStr = uniqueEvents[0].eventDate;
    lastDateStr = uniqueEvents[uniqueEvents.length - 1].eventDate;
  }

  const schoolsMap = new Map();
  const unknownBranchesFound = new Set();
  const allDiscrepancies = [];

  for (const ev of uniqueEvents) {
    if (ev.discrepancies && ev.discrepancies.length > 0) {
      allDiscrepancies.push(...ev.discrepancies.map(d => ({ ...d, eventName: ev.eventName })));
    }

    const eventSchools = new Map();

    for (const stu of ev.students) {
      const regNo = stu.regNo.trim().toUpperCase();
      const branchCode = regNo.substring(2, 5);
      const schoolName = branchMap.get(branchCode) || 'UNKNOWN_SCHOOL';

      if (schoolName === 'UNKNOWN_SCHOOL') {
        unknownBranchesFound.add(branchCode);
      }

      if (!eventSchools.has(schoolName)) {
        eventSchools.set(schoolName, new Map());
      }
      const branchBucket = eventSchools.get(schoolName);
      if (!branchBucket.has(branchCode)) {
        branchBucket.set(branchCode, []);
      }
      branchBucket.get(branchCode).push(regNo);
    }

    for (const [schoolName, branches] of eventSchools.entries()) {
      if (!schoolsMap.has(schoolName)) {
        schoolsMap.set(schoolName, {
          schoolName,
          events: [],
          totalStudents: 0
        });
      }

      const schoolEntry = schoolsMap.get(schoolName);
      const branchList = [];
      let eventStudentCountForSchool = 0;

      const sortedBranchCodes = Array.from(branches.keys()).sort();
      for (const bCode of sortedBranchCodes) {
        const sortedRegs = sortRegNumbers(branches.get(bCode));
        branchList.push({
          branchCode: bCode,
          students: sortedRegs
        });
        eventStudentCountForSchool += sortedRegs.length;
      }

      schoolEntry.events.push({
        eventName: ev.eventName,
        eventDate: ev.eventDate,
        eventTime: ev.eventTime,
        venue: ev.venue || 'Campus',
        dateIso: ev.dateIso,
        startMinutes: ev.startMinutes,
        branches: branchList,
        studentCount: eventStudentCountForSchool
      });

      schoolEntry.totalStudents += eventStudentCountForSchool;
    }
  }

  const schoolSummaryList = Array.from(schoolsMap.values()).map(s => ({
    schoolName: s.schoolName,
    totalStudents: s.totalStudents
  }));

  schoolSummaryList.sort((a, b) => {
    if (b.totalStudents !== a.totalStudents) return b.totalStudents - a.totalStudents;
    return a.schoolName.localeCompare(b.schoolName);
  });

  const totalStudentsProcessed = schoolSummaryList.reduce((acc, curr) => acc + curr.totalStudents, 0);

  let zipFilename = 'all_schools.zip';
  if (firstDateIso && lastDateIso) {
    zipFilename = `all_schools_${firstDateIso}_to_${lastDateIso}.zip`;
  }

  return {
    uniqueEvents,
    schoolsMap,
    schoolSummaryList,
    totalStudentsProcessed,
    dateRange: {
      firstDateStr,
      lastDateStr,
      firstDateIso,
      lastDateIso
    },
    zipFilename,
    warnings: {
      duplicateFiles: duplicateFileWarnings,
      unknownBranches: Array.from(unknownBranchesFound),
      discrepancies: allDiscrepancies
    }
  };
}

export async function generateSchoolWorkbook(schoolName, events) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'VIT SMART Attendance Segregator';
  workbook.lastModifiedBy = 'VIT SMART Attendance Segregator';
  workbook.created = new Date();
  workbook.modified = new Date();

  const safeSheetName = (schoolName || 'SHEET').substring(0, 31);
  const worksheet = workbook.addWorksheet(safeSheetName, {
    views: [{ showGridLines: true }]
  });

  let maxColsUsed = 1;
  let currentRow = 1;

  for (const event of events) {
    if (!event.branches || event.branches.length === 0) continue;

    // Row 1: Event Name (bold, size 12, black, no fill)
    const row1 = worksheet.getRow(currentRow);
    const cell1 = row1.getCell(1);
    cell1.value = event.eventName;
    cell1.font = {
      name: 'Calibri',
      size: 12,
      bold: true,
      color: { argb: 'FF000000' }
    };
    currentRow++;

    // Row 2: Date and Time with light blue fill (D9E1F2) in column A only
    const row2 = worksheet.getRow(currentRow);
    const cell2 = row2.getCell(1);
    cell2.value = `Date ${event.eventDate} | Time : ${event.eventTime}`;
    cell2.font = {
      name: 'Calibri',
      size: 11,
      color: { argb: 'FF000000' }
    };
    cell2.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFD9E1F2' }
    };
    currentRow++;

    // Row 3: Branch codes with yellow fill (FFE699) on headers only
    const row3 = worksheet.getRow(currentRow);
    event.branches.forEach((branch, idx) => {
      const colNum = idx + 1;
      if (colNum > maxColsUsed) maxColsUsed = colNum;

      const cell = row3.getCell(colNum);
      cell.value = branch.branchCode;
      cell.font = {
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: 'FF000000' }
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFFFE699' }
      };
    });
    currentRow++;

    // Row 4+: Reg numbers under branch columns
    let maxBranchStudents = 0;
    event.branches.forEach(b => {
      if (b.students && b.students.length > maxBranchStudents) {
        maxBranchStudents = b.students.length;
      }
    });

    for (let i = 0; i < maxBranchStudents; i++) {
      const row = worksheet.getRow(currentRow + i);
      event.branches.forEach((branch, idx) => {
        const colNum = idx + 1;
        const regNo = branch.students[i];
        if (regNo) {
          const cell = row.getCell(colNum);
          cell.value = regNo;
          cell.font = {
            name: 'Calibri',
            size: 11,
            color: { argb: 'FF000000' }
          };
        }
      });
    }

    currentRow += maxBranchStudents;
    currentRow++; // Blank row separator
  }

  worksheet.getColumn(1).width = 46;
  for (let c = 2; c <= Math.max(maxColsUsed, 10); c++) {
    worksheet.getColumn(c).width = 18;
  }

  return await workbook.xlsx.writeBuffer();
}

export function formatGeneratedDate(dateObj = new Date()) {
  const day = String(dateObj.getDate()).padStart(2, '0');
  const month = MONTH_NAMES[dateObj.getMonth()];
  const year = dateObj.getFullYear();

  let hours = dateObj.getHours();
  const minutes = String(dateObj.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const hoursStr = String(hours).padStart(2, '0');

  return `${day} ${month} ${year}, ${hoursStr}:${minutes} ${ampm}`;
}

export function generateSummaryText(segResult) {
  const {
    uniqueEvents,
    schoolSummaryList,
    totalStudentsProcessed,
    dateRange
  } = segResult;

  const generatedTimestamp = formatGeneratedDate(new Date());
  const dateRangeStr = `${dateRange.firstDateStr} - ${dateRange.lastDateStr}`;

  const lines = [];

  lines.push('=======================================================');
  lines.push('  VIT SMART ATTENDANCE SEGREGATOR - Segregation Summary');
  lines.push(`  Generated : ${generatedTimestamp}`);
  lines.push(`  Date Range: ${dateRangeStr}`);
  lines.push('=======================================================');
  lines.push('');
  lines.push(`--- EVENTS SEGREGATED (${uniqueEvents.length}) ---`);

  for (const ev of uniqueEvents) {
    lines.push(`  * ${ev.eventName} [Single-day]`);
    lines.push(`    Date ${ev.eventDate} | Time : ${ev.eventTime}`);
    lines.push('');
  }

  lines.push('-------------------------------------------------------');
  lines.push(`--- SCHOOL-WISE STUDENT COUNT (${schoolSummaryList.length} schools) ---`);

  schoolSummaryList.forEach((sch, idx) => {
    const rank = String(idx + 1).padStart(3, ' ');
    const schoolNameFormatted = sch.schoolName.padEnd(10, ' ');
    const countFormatted = `${sch.totalStudents} student${sch.totalStudents === 1 ? '' : 's'}`;
    lines.push(` ${rank}.  ${schoolNameFormatted}: ${countFormatted}`);
  });

  lines.push('-------------------------------------------------------');
  lines.push(`  TOTAL STUDENTS PROCESSED : ${totalStudentsProcessed}`);
  lines.push('=======================================================');
  lines.push('  VIT-IST | Office of Innovation, Startup & Technology Transfer');
  lines.push('=======================================================');

  return lines.join('\n');
}

const MATCH_STOPWORDS = new Set([
  'event', 'events', 'workshop', 'program', 'programme', 'initiative', 'intiative',
  'session', 'process', 'od', 'from', 'to', 'am', 'pm', 'the', 'for', 'and', 'of',
  'with', 'in', 'on', 'at', 'by', 'untitled', 'sheet1', 'sheet'
]);

function extractMatchTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok && tok.length >= 2 && !MATCH_STOPWORDS.has(tok) && !/^\d+$/.test(tok));
}

function extractDayClues(text) {
  const clues = new Set();
  const str = String(text || '');
  // Match ordinals like 10th, 10th2, 5th, 12th
  const ordMatches = str.matchAll(/(\d{1,2})(?:st|nd|rd|th)/gi);
  for (const m of ordMatches) {
    const d = parseInt(m[1], 10);
    if (d >= 1 && d <= 31) clues.add(d);
  }
  // Match standalone 1-31 day numbers (e.g. "makerspace 15")
  const plainMatches = str.matchAll(/(?:^|[\s_\-])(\d{1,2})(?=$|[\s_\-.])/g);
  for (const m of plainMatches) {
    const d = parseInt(m[1], 10);
    if (d >= 1 && d <= 31) clues.add(d);
  }
  return clues;
}

/**
 * Enriches parsed segregation events with dates, venues, timings, and coordinators
 * from Registered Events when headers/filenames omit full details.
 */
export function enrichEventsWithRegisteredCatalog(events = [], registeredEvents = []) {
  if (!Array.isArray(events) || events.length === 0 || !Array.isArray(registeredEvents) || registeredEvents.length === 0) {
    return events;
  }

  const candidates = [];
  for (const reg of registeredEvents) {
    const regName = String(reg.eventName || '').trim();
    if (!regName) continue;
    const titleTokens = extractMatchTokens(regName);
    const days = Array.isArray(reg.days) && reg.days.length > 0
      ? reg.days
      : [{ date: reg.date || reg.eventDate || '', venue: reg.venue || '', startTime: reg.startTime || '', endTime: reg.endTime || '' }];

    for (const dayObj of days) {
      const normD = normalizeDate(dayObj.date);
      if (!normD.iso) continue;
      const dayNum = parseInt(normD.iso.split('-')[2], 10);
      const rawTimeRange = dayObj.startTime && dayObj.endTime
        ? `${dayObj.startTime} - ${dayObj.endTime}`
        : (dayObj.startTime || dayObj.endTime || '');
      const normT = rawTimeRange ? normalizeTime(rawTimeRange) : { formatted: '', startMinutes: 0 };

      candidates.push({
        regId: reg.id || '',
        regName,
        regNameLower: regName.toLowerCase(),
        titleTokens,
        dateIso: normD.iso,
        formattedDate: normD.formatted,
        dayNum,
        venue: String(dayObj.venue || reg.venue || '').trim(),
        eventTime: normT.formatted || '',
        startMinutes: normT.startMinutes || 0,
        coordinatorName: String(reg.coordinatorName || '').trim(),
        school: String(reg.school || '').trim()
      });
    }
  }

  if (candidates.length === 0) return events;

  return events.map((ev) => {
    const searchBlob = `${ev.eventName || ''} ${getBaseFilename(ev.filename || '')} ${ev.sheetName || ''}`;
    const evTokens = extractMatchTokens(searchBlob);
    const evNameLower = String(ev.eventName || '').trim().toLowerCase();
    const dayClues = ev.dateIso ? new Set([parseInt(ev.dateIso.split('-')[2], 10)]) : extractDayClues(searchBlob);

    const scored = candidates.map((c) => {
      let score = 0;

      if (ev.dateIso) {
        if (ev.dateIso === c.dateIso) score += 50;
        else return { c, score: -100 };
      } else if (dayClues.has(c.dayNum)) {
        score += 30;
      }

      if (evNameLower && c.regNameLower && evNameLower === c.regNameLower) {
        score += 60;
      } else if (evTokens.length > 0 && c.titleTokens.length > 0) {
        let tokenHits = 0;
        for (const t of evTokens) {
          if (c.titleTokens.includes(t)) {
            tokenHits += 1;
            score += 25;
          } else if (t.length >= 5 && c.titleTokens.some((ct) => ct.startsWith(t.slice(0, 5)))) {
            tokenHits += 1;
            score += 20;
          }
        }
        if (tokenHits > 0 && evTokens.includes(c.regNameLower)) {
          score += 20;
        }
      }

      return { c, score };
    }).filter((x) => x.score >= 30);

    if (scored.length === 0) return ev;

    scored.sort((a, b) => b.score - a.score);
    const topScore = scored[0].score;
    const topTied = scored.filter((x) => x.score === topScore);
    const best = topTied[0].c;

    const allAgreeDate = topTied.every((x) => x.c.dateIso === best.dateIso);
    const uniqueWinner = topTied.length === 1;

    let nextDateIso = ev.dateIso;
    let nextEventDate = ev.eventDate;
    if (!nextDateIso && allAgreeDate) {
      nextDateIso = best.dateIso;
      nextEventDate = best.formattedDate;
    }

    let nextEventTime = ev.eventTime;
    let nextStartMinutes = ev.startMinutes;
    const isSingleOrMissingTime = !nextEventTime || nextEventTime === 'Not Specified' || !/[–-]/.test(nextEventTime);
    if (uniqueWinner && isSingleOrMissingTime && best.eventTime) {
      nextEventTime = best.eventTime;
      nextStartMinutes = best.startMinutes;
    }

    const nextVenue = (!ev.venue || ev.venue === 'Campus') && uniqueWinner && best.venue
      ? best.venue
      : (ev.venue || '');

    const nextEventName = (ev.eventName === 'Untitled Event' && uniqueWinner)
      ? best.regName
      : ev.eventName;

    const sortedRegs = (ev.students || []).map((s) => s.regNo).sort();
    return {
      ...ev,
      regEventId: ev.regEventId || (uniqueWinner ? best.regId : ''),
      eventName: nextEventName,
      eventDate: nextEventDate,
      dateIso: nextDateIso,
      eventTime: nextEventTime,
      startMinutes: nextStartMinutes,
      venue: nextVenue,
      coordinatorName: ev.coordinatorName || (uniqueWinner ? best.coordinatorName : ''),
      school: ev.school || (uniqueWinner ? best.school : ''),
      signature: `${nextEventName.toLowerCase()}__${nextEventDate}__${nextEventTime}__${sortedRegs.join(',')}`
    };
  });
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isExactTitleMatch(segName, regName) {
  const seg = String(segName || '').trim().toLowerCase();
  const reg = String(regName || '').trim().toLowerCase();
  if (!seg || !reg) return false;
  if (seg === reg) return true;
  if (reg.length <= 4) {
    return new RegExp(`(?:^|[^a-z0-9])${escapeRegex(reg)}(?:$|[^a-z0-9])`, 'i').test(seg);
  }
  return seg.includes(reg);
}

/**
 * Computes registered events that have not yet been segregated, matching against
 * segregation history by event ID, exact/token title overlap, venue+date, or date slot coverage.
 */
export function computePendingRegisteredEvents(registeredEvents = [], historyRecords = []) {
  if (!Array.isArray(registeredEvents) || registeredEvents.length === 0) return [];
  if (!Array.isArray(historyRecords) || historyRecords.length === 0) return registeredEvents;

  const segregatedIds = new Set();
  const segEntries = [];

  for (const h of historyRecords) {
    if (Array.isArray(h.segregatedEventIds)) {
      h.segregatedEventIds.forEach((id) => {
        if (id) segregatedIds.add(id);
      });
    }

    const perRunMap = new Map();
    const addRunEntry = (name, venue, dateStr) => {
      const cleanName = String(name || '').replace(/^[•\-\s]+/, '').trim();
      if (!cleanName) return;
      const normD = normalizeDate(dateStr);
      const fallbackDate = !normD.iso ? normalizeDate(cleanName) : normD;
      const dateIso = normD.iso || fallbackDate.iso || '';
      const key = `${cleanName.toLowerCase()}__${dateIso}`;
      if (!perRunMap.has(key)) {
        perRunMap.set(key, {
          name: cleanName,
          venueLower: String(venue || '').trim().toLowerCase(),
          dateIso,
          tokens: extractMatchTokens(cleanName)
        });
      } else if (venue && (!perRunMap.get(key).venueLower || perRunMap.get(key).venueLower === 'campus')) {
        perRunMap.get(key).venueLower = String(venue).trim().toLowerCase();
      }
    };

    const rawLines = String(h.eventsSegregated || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of rawLines) {
      const parts = line.replace(/^[•\-\s]+/, '').split('|').map((p) => p.trim());
      if (parts.length >= 3) {
        const dateOnlyPart = parts[2].replace(/\(.*\)\s*$/, '').trim();
        addRunEntry(parts[0], parts[1], dateOnlyPart);
      } else {
        addRunEntry(parts[0], '', '');
      }
    }

    if (h.studentsBySchool && typeof h.studentsBySchool === 'object') {
      Object.values(h.studentsBySchool).forEach((schoolEvents) => {
        if (!Array.isArray(schoolEvents)) return;
        schoolEvents.forEach((evItem) => {
          addRunEntry(evItem.eventName, evItem.venue, evItem.date);
        });
      });
    }

    if (perRunMap.size === 0 && h.eventDates) {
      String(h.eventDates)
        .split(',')
        .map((d) => normalizeDate(d.trim()).iso)
        .filter(Boolean)
        .forEach((iso) => addRunEntry(h.eventsSegregated || `Segregated ${iso}`, '', iso));
    }

    perRunMap.forEach((entry) => segEntries.push(entry));
  }

  const regDescriptors = registeredEvents.map((ev) => {
    const days = Array.isArray(ev.days) && ev.days.length > 0
      ? ev.days
      : [{ date: ev.date || '', venue: ev.venue || '' }];
    const dayDates = new Set(days.map((d) => normalizeDate(d.date).iso).filter(Boolean));
    const venues = new Set(
      days
        .map((d) => String(d.venue || '').trim().toLowerCase())
        .filter((v) => v && v !== 'campus')
    );
    return {
      ev,
      id: ev.id,
      regName: String(ev.eventName || '').trim(),
      tokens: extractMatchTokens(ev.eventName),
      dayDates,
      venues,
      segregated: Boolean(ev.id && segregatedIds.has(ev.id))
    };
  });

  const unconsumedEntries = [];

  // Pass 1: Match by exact title or strong keyword + date/venue overlap
  for (const seg of segEntries) {
    let bestDesc = null;
    let bestScore = 0;

    for (const desc of regDescriptors) {
      let score = 0;
      const dateMatches = seg.dateIso && desc.dayDates.has(seg.dateIso);

      if (isExactTitleMatch(seg.name, desc.regName)) {
        score += !seg.dateIso || dateMatches ? 80 : 35;
      }

      if (seg.dateIso) {
        if (dateMatches) score += 50;
        else if (score < 70) continue;
      }

      if (seg.tokens.length > 0 && desc.tokens.length > 0) {
        for (const t of seg.tokens) {
          if (desc.tokens.includes(t)) score += 25;
          else if (t.length >= 5 && desc.tokens.some((dt) => dt.startsWith(t.slice(0, 5)))) score += 20;
        }
      }

      if (seg.venueLower && seg.venueLower !== 'campus' && desc.venues.has(seg.venueLower)) {
        score += 20;
      }

      if (score > bestScore) {
        bestScore = score;
        bestDesc = desc;
      }
    }

    if (bestDesc && bestScore >= 70) {
      bestDesc.segregated = true;
    } else {
      unconsumedEntries.push(seg);
    }
  }

  // Pass 2: Date-slot coverage for generic filenames (e.g., "10th", "10th2")
  const unconsumedByDate = new Map();
  for (const seg of unconsumedEntries) {
    if (!seg.dateIso) continue;
    if (!unconsumedByDate.has(seg.dateIso)) unconsumedByDate.set(seg.dateIso, []);
    unconsumedByDate.get(seg.dateIso).push(seg);
  }

  const remainingAfterPass2 = [];
  const consumedInPass2 = new Set();

  for (const [dateIso, entriesOnDate] of unconsumedByDate.entries()) {
    const remainingOnDate = regDescriptors.filter((d) => !d.segregated && d.dayDates.has(dateIso));
    if (remainingOnDate.length > 0 && entriesOnDate.length >= remainingOnDate.length) {
      remainingOnDate.forEach((d) => {
        d.segregated = true;
      });
      entriesOnDate.slice(0, remainingOnDate.length).forEach((seg) => consumedInPass2.add(seg));
    }
  }

  for (const seg of unconsumedEntries) {
    if (!consumedInPass2.has(seg)) remainingAfterPass2.push(seg);
  }

  // Pass 3: Strong title-token fallback when a leftover entry used an outdated template date
  for (const seg of remainingAfterPass2) {
    if (!seg.tokens || seg.tokens.length < 2) continue;
    let bestDesc = null;
    let bestHits = 0;

    for (const desc of regDescriptors) {
      if (desc.segregated || desc.tokens.length < 2) continue;
      let hits = 0;
      for (const t of desc.tokens) {
        if (seg.tokens.includes(t) || (t.length >= 5 && seg.tokens.some((st) => st.startsWith(t.slice(0, 5))))) {
          hits += 1;
        }
      }
      const allDescTokensMatched = hits === desc.tokens.length;
      if (allDescTokensMatched && hits >= 2 && hits > bestHits) {
        bestHits = hits;
        bestDesc = desc;
      }
    }

    if (bestDesc) {
      bestDesc.segregated = true;
    }
  }

  return regDescriptors.filter((d) => !d.segregated).map((d) => d.ev);
}

/**
 * High-level orchestration for client-side processing:
 * Parses uploaded files into preview data
 */
export async function processFilesForPreview(fileList, customMappings = null, registeredEvents = []) {
  const rawParsed = [];
  for (const file of fileList) {
    const arrayBuffer = await file.arrayBuffer();
    const parsed = await parseExcelBuffer(arrayBuffer, file.name, customMappings);
    rawParsed.push(...parsed);
  }

  const allEvents = enrichEventsWithRegisteredCatalog(rawParsed, registeredEvents);
  const segResult = segregateAttendance(allEvents, customMappings);

  return {
    rawEvents: allEvents,
    previewData: {
      success: true,
      events: allEvents.map(e => ({
        id: e.id,
        regEventId: e.regEventId || '',
        filename: e.filename,
        sheetName: e.sheetName,
        eventName: e.eventName,
        eventDate: e.eventDate,
        dateIso: e.dateIso,
        eventTime: e.eventTime,
        startMinutes: e.startMinutes,
        venue: e.venue || 'Campus',
        coordinatorName: e.coordinatorName || '',
        totalRowsFound: e.totalRowsFound,
        validRowsCount: e.validRowsCount,
        duplicatesRemoved: e.duplicatesRemoved,
        rowsSkipped: e.rowsSkipped,
        unknownBranches: e.unknownBranches,
        discrepancies: e.discrepancies,
        signature: e.signature,
        studentCount: e.students.length
      })),
      schoolSummary: segResult.schoolSummaryList,
      totalStudentsProcessed: segResult.totalStudentsProcessed,
      dateRange: segResult.dateRange,
      suggestedZipName: segResult.zipFilename,
      warnings: segResult.warnings,
      defaultSchools: defaultSchoolsConfig
    }
  };
}

/**
 * High-level orchestration for generating final ZIP entirely in client memory
 */
export async function generateSegregatedZipClient(rawEvents, eventOverrides = {}, customMappings = null) {
  // Apply overrides
  const updatedEvents = rawEvents.map(orig => {
    const ev = { ...orig, students: [...orig.students] };
    const override = eventOverrides[ev.id] || eventOverrides[ev.filename];
    if (override) {
      if (override.eventName) ev.eventName = override.eventName.trim();
      if (override.eventDate) {
        ev.eventDate = override.eventDate.trim();
        const normD = normalizeDate(ev.eventDate);
        if (normD.iso) {
          ev.dateIso = normD.iso;
          ev.eventDate = normD.formatted;
        }
      }
      if (override.eventTime) {
        ev.eventTime = override.eventTime.trim();
        const normT = normalizeTime(ev.eventTime);
        if (normT.startMinutes !== undefined) {
          ev.startMinutes = normT.startMinutes;
          ev.eventTime = normT.formatted;
        }
      }
      const sortedRegs = ev.students.map(s => s.regNo).sort();
      ev.signature = `${ev.eventName.toLowerCase()}__${ev.eventDate}__${ev.eventTime}__${sortedRegs.join(',')}`;
    }
    return ev;
  });

  const segResult = segregateAttendance(updatedEvents, customMappings);
  const zip = new JSZip();

  const schoolBreakdown = {};
  const studentsBySchool = {};
  const allUniqueRegs = new Set();

  for (const [schoolName, schoolData] of segResult.schoolsMap.entries()) {
    const buffer = await generateSchoolWorkbook(schoolName, schoolData.events);
    zip.file(`${schoolName}.xlsx`, buffer);
    schoolBreakdown[schoolName] = schoolData.totalStudents || 0;
    studentsBySchool[schoolName] = (schoolData.events || []).map((ev) => ({
      eventName: ev.eventName || 'Event',
      date: ev.dateIso || ev.eventDate || '',
      venue: ev.venue || 'Campus',
      time: ev.eventTime || '',
      branches: ev.branches || []
    }));
    (schoolData.events || []).forEach((ev) => {
      (ev.branches || []).forEach((b) => {
        (b.students || []).forEach((reg) => allUniqueRegs.add(reg));
      });
    });
  }

  const summaryText = generateSummaryText(segResult);
  zip.file('SEGREGATION_SUMMARY.txt', summaryText);

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  return {
    blob: zipBlob,
    filename: segResult.zipFilename,
    schoolsCount: segResult.schoolSummaryList.length,
    totalStudents: segResult.totalStudentsProcessed,
    dateRange: segResult.dateRange,
    schoolBreakdown,
    studentsBySchool,
    allStudents: Array.from(allUniqueRegs)
  };
}

