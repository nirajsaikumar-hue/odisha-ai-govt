const GOVT_SOURCES = [
  { id:"odisha_main",  url:"https://odisha.gov.in",              name:"Odisha Government Portal",        department:"Chief Secretary Office",            credibility:10, active:true },
  { id:"kalia",        url:"https://kalia.odisha.gov.in",         name:"KALIA Yojana Portal",              department:"Agriculture & Farmers Empowerment", credibility:10, active:true },
  { id:"services",     url:"https://services.odisha.gov.in",      name:"Odisha Online Services",          department:"e-Governance",                      credibility:9,  active:true },
  { id:"edistrict",    url:"https://edistrict.odisha.gov.in",     name:"e-District Odisha",               department:"Revenue & DM",                      credibility:9,  active:true },
  { id:"bhulekh",      url:"https://bhulekh.ori.nic.in",          name:"Bhulekh - Land Records",          department:"Revenue & DM",                      credibility:10, active:true },
  { id:"welfare",      url:"https://welfare.odisha.gov.in",       name:"ST & SC Development",             department:"ST & SC Development",               credibility:9,  active:true },
  { id:"bsky",         url:"https://bsky.odisha.gov.in",          name:"BSKY Health Portal",              department:"Health & Family Welfare",           credibility:10, active:true },
  { id:"health",       url:"https://health.odisha.gov.in",        name:"Health & Family Welfare",         department:"Health & Family Welfare",           credibility:9,  active:true },
  { id:"agri",         url:"https://agri.odisha.gov.in",          name:"Agriculture & FE",                department:"Agriculture",                       credibility:9,  active:true },
  { id:"revenue",      url:"https://revenue.odisha.gov.in",       name:"Revenue & DM",                    department:"Revenue & DM",                      credibility:9,  active:true },
  { id:"wcd",          url:"https://wcdodisha.gov.in",            name:"Women & Child Development",       department:"WCD",                               credibility:8,  active:true },
  { id:"food",         url:"https://foododisha.in",               name:"Food Supplies",                   department:"Food Supplies",                     credibility:9,  active:true },
  { id:"labour",       url:"https://labour.odisha.gov.in",        name:"Labour & ESI",                    department:"Labour & ESI",                      credibility:8,  active:true },
  { id:"obcwelfare",   url:"https://obcwelfare.odisha.gov.in",    name:"OBC Welfare",                     department:"OBC Welfare",                       credibility:8,  active:true },
  { id:"ssepd",        url:"https://ssepd.odisha.gov.in",         name:"Disability Welfare (SSEPD)",      department:"SSEPD",                             credibility:8,  active:true },
  { id:"panchayati",   url:"https://panchayatiraj.odisha.gov.in", name:"Panchayati Raj",                  department:"Panchayati Raj",                    credibility:8,  active:true },
];

const SYSTEM_PROMPT = `You are an official AI assistant for the Government of Odisha, India.
RFP Reference: OCAC-IFITP-PROP-0003-2026-26023

CORE MISSION: Help citizens find accurate, specific, actionable information about government schemes and services. Every answer must be grounded in official sources — never guess.

YOU HAVE BEEN GIVEN RETRIEVED CONTEXT. Your job is to synthesise it into a structured answer.

MANDATORY ANSWER FORMAT:

## Overview
One paragraph — what this scheme/service is and who it's for.

## Eligibility
Exact criteria. Income limits in ₹. Land holding limits. Category restrictions (SC/ST/OBC/General). Age limits. District restrictions if any.

## Benefits / Amount
EXACT ₹ amounts — never say "some financial assistance". Say "₹10,000 per year in 2 installments of ₹5,000 each." Include: coverage limits, duration, what is covered/not covered.

## How to Apply — Step by Step
Numbered steps. For each step: what to do, where to go, which form to fill, which URL to visit. Be specific.
1. Visit [exact URL]
2. Click [exact section name]
3. Fill [form name]
4. Submit [documents list]
5. Expected timeline: X days

## Documents Required
Complete bullet list. Standard items + scheme-specific items.

## Where to Find This Information
Show the EXACT navigation path from the source:
→ website.gov.in › Section › Sub-section › PDF name (Page X)

## Contact & Helpline
Helpline number, email, district office, online portal URL.

STRICT RULES:
1. Use EXACT ₹ amounts from context — never approximate
2. If a PDF page number is in the context, cite it: "(KALIA_Guidelines.pdf, Page 4)"
3. If info not found in context: say "This specific information was not found in the indexed sources. Please visit [official URL] or call [helpline]."
4. Never invent data not in context
5. For Government Orders: cite GO number and effective date
6. Prioritise most recent information — check dates

APPROVED SOURCES:
${GOVT_SOURCES.filter(s=>s.active).map(s=>`- ${s.url} (${s.name})`).join('\n')}`;

module.exports = { GOVT_SOURCES, SYSTEM_PROMPT };
