import re
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

NAVY = RGBColor(0x1F, 0x2F, 0x6B)

def border(p, side='bottom', sz=8):
    pPr = p._p.get_or_add_pPr(); b = OxmlElement('w:pBdr'); e = OxmlElement(f'w:{side}')
    e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), str(sz)); e.set(qn('w:space'), '1'); e.set(qn('w:color'), '000000')
    b.append(e); pPr.append(b)

def field(run, instr):
    for t, txt in (('begin', None), (None, instr), ('end', None)):
        if t:
            f = OxmlElement('w:fldChar'); f.set(qn('w:fldCharType'), t); run._r.append(f)
        else:
            i = OxmlElement('w:instrText'); i.set(qn('xml:space'), 'preserve'); i.text = txt; run._r.append(i)

def new_doc():
    d = Document()
    s = d.sections[0]
    s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.left_margin = s.right_margin = Cm(2.2); s.top_margin = Cm(4.6); s.bottom_margin = Cm(2.6)
    s.header_distance = Cm(0.8); s.footer_distance = Cm(0.8)
    st = d.styles['Normal']; st.font.name = 'Arial'; st.font.size = Pt(10.5)
    st.element.rPr.rFonts.set(qn('w:eastAsia'), 'Arial')
    st.paragraph_format.space_after = Pt(6); st.paragraph_format.line_spacing = 1.15
    # header
    h = s.header; p = h.paragraphs[0]; p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture('logo.png', width=Cm(6.2)); p.paragraph_format.space_after = Pt(2)
    p2 = h.add_paragraph(); p2.alignment = WD_ALIGN_PARAGRAPH.CENTER; p2.paragraph_format.space_after = Pt(0)
    r = p2.add_run('TAMIL NADU STARTUP AND INNOVATION MISSION'); r.bold = True; r.font.size = Pt(10.5); r.font.color.rgb = NAVY
    p3 = h.add_paragraph(); p3.alignment = WD_ALIGN_PARAGRAPH.CENTER; p3.paragraph_format.space_after = Pt(2)
    r = p3.add_run('(A Section 8, Company under the MSME Department, Government of Tamil Nadu)'); r.italic = True; r.font.size = Pt(9); r.font.color.rgb = NAVY
    border(p3, 'bottom', 12)
    # footer
    f = s.footer; fp = f.paragraphs[0]; fp.alignment = WD_ALIGN_PARAGRAPH.CENTER; fp.paragraph_format.space_after = Pt(0); border(fp, 'top', 6)
    r = fp.add_run('StartupTN'); r.bold = True; r.font.size = Pt(8); r.font.color.rgb = NAVY
    r = fp.add_run(', No. 327, CMRL Building, 10th Floor, Anna Salai, Nandanam, Chennai 600 035'); r.font.size = Pt(8); r.font.color.rgb = NAVY
    fp2 = f.add_paragraph(); fp2.alignment = WD_ALIGN_PARAGRAPH.CENTER; fp2.paragraph_format.space_after = Pt(0)
    r = fp2.add_run('Phone: 044 – 22256789 | E-mail: ceo@startuptn.in | Website: www.startuptn.in    Page '); r.font.size = Pt(8); r.font.color.rgb = NAVY
    r2 = fp2.add_run(); r2.font.size = Pt(8); field(r2, 'PAGE')
    return d

def add(d, text='', bold=False, align='j', size=None, after=None, before=None, indent=None, italic=False, keep=False, color=None):
    p = d.add_paragraph()
    p.alignment = {'j': WD_ALIGN_PARAGRAPH.JUSTIFY, 'c': WD_ALIGN_PARAGRAPH.CENTER, 'l': WD_ALIGN_PARAGRAPH.LEFT}[align]
    if after is not None: p.paragraph_format.space_after = Pt(after)
    if before is not None: p.paragraph_format.space_before = Pt(before)
    if indent: p.paragraph_format.left_indent = Cm(indent)
    if keep: p.paragraph_format.keep_with_next = True
    for i, part in enumerate(re.split(r'\*\*', text)):
        if not part: continue
        r = p.add_run(part); r.bold = bold or (i % 2 == 1); r.italic = italic
        if size: r.font.size = Pt(size)
        if color: r.font.color.rgb = color
    return p

def title(d, t): return add(d, t, bold=True, align='c', size=13, after=10, keep=True)
def head(d, t): return add(d, t, bold=True, align='l', size=11, before=8, after=3, keep=True)
def bullet(d, t, indent=1.0):
    p = add(d, '•  ' + t, indent=indent, after=3); p.paragraph_format.first_line_indent = Cm(-0.5); return p
def pagebreak(d): pass

def table(d, rows, widths, header=False, borders=True):
    t = d.add_table(rows=len(rows), cols=len(rows[0])); t.alignment = WD_TABLE_ALIGNMENT.CENTER
    if borders: t.style = 'Table Grid'
    for i, row in enumerate(rows):
        for j, txt in enumerate(row):
            c = t.cell(i, j); c.width = Cm(widths[j]); p = c.paragraphs[0]; p.paragraph_format.space_after = Pt(2)
            for k, part in enumerate(re.split(r'\*\*', txt)):
                if part:
                    r = p.add_run(part); r.bold = (k % 2 == 1) or (header and i == 0)
    return t

def sign_block(d, left_lbl, right_lbl, ln, ldes, rn, rdes, lco, rco):
    sp = d.add_paragraph(); sp.paragraph_format.keep_with_next = True
    rows = [[f'**{left_lbl}**', f'**{right_lbl}**'], ['Signature:\n\n\n', 'Signature:\n{{LESSEE_SIGNATURE}}\n\n'], [f'Name: {ln}', f'Name: {rn}'],
            [f'Designation: {ldes}', f'Designation: {rdes}'], [f'Company Name: {lco}', f'Company Name: {rco}'], ['Date: {{START_DATE}}', 'Date: {{START_DATE}}'], ['Official Seal:\n\n\n', 'Official Seal:\n{{LESSEE_SEAL}}\n\n']]
    t = table(d, rows, [8.2, 8.2], borders=False)
    for ri, row in enumerate(t.rows):
        trPr = row._tr.get_or_add_trPr(); cs = OxmlElement('w:cantSplit'); trPr.append(cs)
        if ri < len(t.rows) - 1:
            for c in row.cells:
                for p in c.paragraphs: p.paragraph_format.keep_with_next = True

LESSOR = 'Tamil Nadu Startup and Innovation Mission (StartupTN)'
EOF = None

# ===================== SHORT AGREEMENT =====================
def short():
    d = new_doc()
    add(d, 'Agreement No.: {{AGREEMENT_NO}}', align='l', size=9, after=2)
    title(d, 'SHORT-TERM CO-WORKING SPACE USAGE AGREEMENT')
    add(d, 'This Agreement was made at Chennai on this {{DAY}} day of {{MONTH}} {{YEAR}}.')
    add(d, 'BETWEEN', align='c', after=2)
    add(d, 'M/s. Tamil Nadu Startup and Innovation Mission (StartupTN), having its Registered Office at No. 327, 10th Floor, CMRL Metro-S Building, Nandanam, Chennai – 600 035, represented by its Authorized Signatory, hereinafter referred to as the “Service Provider”;')
    add(d, 'AND', align='c', after=2)
    add(d, 'M/s. {{COMPANY}}, having its registered office at {{ADDRESS}}, represented by {{REPRESENTATIVE}}, hereinafter referred to as the “User”.')
    add(d, 'The Service Provider and the User are collectively referred to as the “Parties”.')
    head(d, '1. Purpose and Nature of Agreement')
    add(d, 'StartupTN agrees to provide the User with temporary access to its co-working facilities at the 10th Floor, CMRL Metro-S Building, Nandanam, Chennai – 600 035, for business and professional purposes.')
    add(d, 'This Agreement grants only temporary permission to use the allotted workspace and shall not create any tenancy, leasehold, sub-lease, ownership or permanent possession rights in favour of the User.')
    head(d, '2. Duration of Usage')
    add(d, 'The usage period shall commence from {{START_DATE}} and end on {{END_DATE}}, being a period of {{DURATION}}, which does not exceed three months.')
    add(d, 'Any extension shall require prior written approval from StartupTN, subject to availability and applicable charges.')
    head(d, '3. Workspace Details')
    for t in ['Workspace / Seat Number: {{SEAT_NOS}}', 'Number of Seats: {{SEAT_COUNT}}', 'Purpose of Usage: {{PURPOSE}}', 'Usage Period: {{START_DATE}} to {{END_DATE}}']: bullet(d, t)
    head(d, '4. Usage Charges and Payment')
    add(d, 'The User shall pay the applicable co-working charges in advance as approved by StartupTN.')
    for t in ['Usage Charges: Rs. {{CHARGES}}', 'GST / Applicable Taxes (18%): Rs. {{GST}}', 'Total Amount: Rs. {{TOTAL}}']: bullet(d, t)
    add(d, 'The payment shall be made in full before commencement of usage. No refund shall be admissible for non-utilisation of the workspace, except as approved under the applicable cancellation policy or required by law.')
    head(d, '5. Access and Facilities')
    add(d, 'The User shall access the workspace only during the working hours prescribed by StartupTN and shall follow all security and entry procedures of CMRL.')
    add(d, 'Common facilities such as internet, furniture and other amenities may be utilised subject to availability and applicable guidelines. Additional facilities shall be charged separately wherever applicable.')
    head(d, '6. Terms of Usage')
    add(d, 'The User shall:', after=3)
    for t in ['a. Use the workspace only for legitimate business and professional activities.', 'b. Maintain cleanliness and decorum within the premises.', 'c. Not transfer, share or sublet the allotted workspace to any third party.', 'd. Not damage or misuse the furniture, equipment or facilities.', 'e. Not smoke, consume alcohol or engage in any illegal or unauthorised activity within the premises.', 'f. Follow all safety, security and operational instructions issued by StartupTN and CMRL.', 'g. Obtain prior written approval for any additional installations, alterations or external events.']:
        add(d, t, indent=0.8, after=2)
    head(d, '7. Address Usage and NOC')
    add(d, 'This Agreement shall not automatically entitle the User to utilise the StartupTN / CMRL premises address for GST registration, company registration or any other statutory purpose. Any such request shall require separate written approval and issuance of an NOC by StartupTN, subject to applicable permissions and legal requirements.')
    head(d, '8. Liability and Damage')
    add(d, 'The User shall be responsible for the safety of its personal belongings and shall compensate StartupTN for any damage caused to the premises, furniture, equipment or facilities by the User or its representatives.')
    add(d, 'StartupTN shall not be responsible for loss or damage to the User\'s personal belongings, except where liability arises under applicable law.')
    head(d, '9. Termination')
    add(d, 'This Agreement shall automatically expire upon completion of the agreed usage period.')
    add(d, 'StartupTN reserves the right to immediately terminate or suspend access in case of non-payment, violation of the terms of this Agreement, misuse of facilities or breach of applicable rules and regulations.')
    add(d, 'Upon expiry or termination, the User shall immediately vacate the workspace and remove all personal belongings.')
    head(d, '10. General Conditions and Jurisdiction')
    add(d, 'The User shall comply with all applicable laws, building regulations, fire and safety requirements and instructions issued by StartupTN and CMRL.')
    add(d, 'This Agreement shall be subject to the principal lease/licence arrangement between StartupTN and CMRL. Any disputes arising out of this Agreement shall be subject to the jurisdiction of the competent courts in Chennai.')
    add(d, 'IN WITNESS WHEREOF', bold=True, align='l', before=8, keep=True)
    add(d, 'The Parties have read and agreed to the above terms and have executed this Agreement on the date mentioned above.', keep=True)
    sign_block(d, 'For StartupTN', 'For the User', '{{LESSOR_NAME}}', '{{LESSOR_DESIGNATION}}', '{{USER_NAME}}', '{{USER_DESIGNATION}}', LESSOR, '{{COMPANY}}')
    add(d, 'This is a computer-generated agreement issued through the StartupTN Visitor Management System (Agreement No. {{AGREEMENT_NO}}). The Lessee’s signature and seal have been affixed from the images uploaded by the Lessee. The authenticity of this agreement can be confirmed with StartupTN by quoting the Agreement No.', align='c', size=8.5, before=14, italic=True)
    d.save('Short_Term_Agreement_TEMPLATE.docx')

# ===================== LONG AGREEMENT =====================
def long_():
    d = new_doc()
    add(d, 'Agreement No.: {{AGREEMENT_NO}}', align='l', size=9, after=2)
    title(d, 'CO-WORKING SPACE SUB-LEASE AGREEMENT')
    add(d, 'This Co-Working Space Sub-Lease Agreement is made at Chennai on this {{DAY}} day of {{MONTH}} {{YEAR}} by and between:')
    add(d, 'M/s. Tamil Nadu Startup and Innovation Mission, having its Registered Office at No. 327, 10th Floor, CMRL Building, Nandanam, Chennai – 600 035, represented by its Authorized Signatory (“Sub-Lessor”), hereinafter referred to as the “LESSOR” (which expression shall, unless repugnant to the context or meaning thereof, mean and include its successors, permitted assigns or anyone claiming through or under it, as per the resolution of the Board of M/s. Tamil Nadu Startup and Innovation Mission) of the ONE PART;')
    add(d, 'AND', align='c', after=2)
    add(d, 'M/s. {{COMPANY}}, having its Registered Office at {{ADDRESS}}, represented by {{REPRESENTATIVE}}, hereinafter referred to as the “LESSEE” (which expression shall, unless repugnant to the context or the meaning thereof, mean and include its successors and permitted assigns) of the OTHER PART;')
    add(d, 'The Lessor and the Lessee are hereinafter jointly referred to as the “Parties” and individually as a “Party”.')
    add(d, '**WHEREAS** the Lessor is in physical possession of 22,700 sq. ft. on the 10th Floor of the CMRL Head Office Complex and has the right to create its own interior fit-out and also the right to sub-lease part of its premises to any third party, subject to the terms and conditions agreed between M/s. CMRL and M/s. Tamil Nadu Startup and Innovation Mission, and has invited applications from interested eligible startups for making use of the co-working space on sub-lease basis.')
    add(d, '**WHEREAS** the Lessee, after viewing the premises and the amenities thereon, has submitted an application requesting allotment of co-working space at 10th Floor, CMRL Head Office Building, Nandanam, Chennai on sub-lease basis, and the Lessor has decided to allot the said co-working space to the Lessee on sub-lease basis.')
    add(d, '**WHEREAS** the Lessor agrees to sub-lease to the Lessee, and the Lessee agrees to take on sub-lease, the co-working space comprising dedicated co-working seat(s) no. {{SEAT_NOS}} on the 10th Floor, CMRL Head Office Building, Nandanam, Chennai, as described in Schedule – A (the “Co-working Space”), on the terms and conditions set out hereinafter, in accordance with this Sub-Lease Agreement and any amendments thereto (such amendments to be effected in accordance with the provisions of this Sub-Lease Agreement). Schedules A and B form an integral part of this Sub-Lease Agreement. The Lessee shall use and occupy the Co-working Space solely for such use as represented to the Lessor, namely {{PURPOSE}}, and for no other purpose without the prior written approval of the Lessor.')
    add(d, '**NOW THIS SUB-LEASE AGREEMENT WITNESSETH AS FOLLOWS:**', align='l', before=4)
    C = [
     ('1. Nature of this agreement:', 'This Co-working Space Sub-Lease Agreement is a mere permission for the Lessee to use the Co-working Space as described in Schedule – A of this agreement. The whole of the 10th Floor, including the dedicated co-working seat(s) no. {{SEAT_NOS}}, is in the Lessor’s possession and control. No tenancy or other right, title, interest or possession whatsoever is created or intended to be created by this agreement in favour of the Lessee. The Lessee agrees not to assign, sub-let, transfer or part with possession of the Co-working Space to any other person or company.'),
     ('2. Duration of the agreement:', 'This agreement lasts for a period of {{TERM_MONTHS}} and may thereafter be extended for successive periods, equivalent to the initial term or a period of 3 months (whichever is shorter), until brought to an end by the Lessor. The fees on any renewal will be at the then prevailing rate, unless otherwise agreed by the Lessor in writing.'),
     ('3. Date of Commencement of the agreement:', 'The obligations under this agreement commence from {{START_DATE}} and, for the initial term, continue up to {{END_DATE}}.'),
     ('4. Confidentiality:', 'The terms of this Agreement are confidential. Neither the Lessor nor the Lessee shall disclose them without the other’s consent unless required to do so by law or an official authority. This obligation continues after the expiry of this Agreement.'),
     ('5. Jurisdiction:', 'The Civil Courts in Chennai shall have exclusive jurisdiction in the event any disputes or differences arise in respect of, out of, relating to and/or touching this Agreement.'),
     ('6. Notices:', 'All formal notices under this Agreement must be in writing.'),
     ('7. Service of notices:', 'A notice shall be deemed to have been served on the Lessee if delivered to the Co-working Space allotted to the Lessee or posted to the last known address of the Lessee, and in the latter case shall be deemed to have been served on the third working day after posting. An email sent to the Lessee’s email address shall be deemed to have been served on the same date as the email. The Lessee is expected to keep its communication address, including email, updated with the Lessor in writing at all times.'),
     ('8. Inspection and Maintenance:', 'The Lessor has the right to enter and inspect the Co-working Space allotted to the Lessee at any time. However, except for emergency reasons, complaints or otherwise, the Lessor shall notify the Lessee verbally or electronically in advance of the date and time of inspection and/or of testing, repair or works other than routine inspection, cleaning and maintenance. The Lessor shall also endeavour to respect reasonable security procedures to protect the confidentiality of the Lessee’s business.'),
     ('9. Insurance:', 'It is the Lessee’s responsibility to arrange insurance of its own property which it brings into the Co-working Space and for its own liability to its employees and to third parties.'),
    ]
    for h, t in C: add(d, f'**{h}** {t}')
    add(d, '**10. Head Lease**', align='l', after=2, keep=True)
    add(d, 'i. The Lessee acknowledges that this Agreement is subject to the Head-lease / Licence under which the Lessor holds the Co-working Space, and further acknowledges that it is aware of the provisions of the Head-lease / Licence and will observe and obey all the terms, covenants and conditions contained in it.', indent=0.8, after=3)
    add(d, 'ii. The Parties agree that this Agreement is dependent and conditional upon the Head-lease / Licence and that, if the Head-lease / Licence is terminated for any reason, this Agreement shall also immediately terminate without prejudice to any antecedent rights.', indent=0.8, after=3)
    add(d, 'iii. Identification Documents: The Lessee agrees to provide all documents pertaining to the identification of the Company (mentioned in this agreement) and of the person executing the agreement, as deemed relevant by the Lessor, for the purpose of verification of the legitimate existence of the business. The Lessee authorises the Lessor to conduct verification of the legitimate existence of the Lessee’s business and/or standard business verification to execute the agreement.', indent=0.8)
    C2 = [
     ('11. Lease rent per month:', 'The lease rent per month shall be as described in Schedule – B of this agreement, and shall be payable every month in advance on the first day of each month to the Lessor, irrespective of the usage of the Co-working Space by the Lessee.'),
     ('12. Renewal:', 'This agreement may be renewed by the Lessee after the expiry of the term specified in Clause 2 of this agreement, subject to the conditions that (i) the Lessor shall have the right to increase the monthly rent for every renewal, (ii) the Lessee shall submit the request for renewal one month in advance, and (iii) the period of renewal shall be as per Clause 2 of this agreement. A fresh agreement shall be issued for each renewal period.'),
     ('13. TDS:', 'The Lessee shall be entitled to deduct tax at source (TDS) on the amounts paid towards fees and services, in accordance with the provisions of the Income Tax Act, 1961 as applicable from time to time. The Lessee shall promptly and regularly furnish the tax deduction certificates in respect thereof to the Lessor, on a quarterly basis. Failure on the part of the Lessee to furnish the certificate shall be considered a material breach of this Agreement and shall entitle the Lessor to terminate this Agreement.'),
     ('14. Invoices:', 'The Lessor will send all invoices electronically with DSC or as duly signed invoices. Notification of invoices shall constitute a demand for payment.'),
     ('15. Late Payment:', 'No default interest shall be charged on delayed payment of the monthly lease rent. Instead, if the monthly lease rent is not paid by the due date, the Lessor shall be entitled, with courtesy and in accordance with this Agreement, to terminate the booking and this Agreement, and to request the Lessee politely to vacate the Co-working Space and hand it over in accordance with Clause 30. The Lessor also reserves the right to withhold services (including, for the avoidance of doubt, denying the Lessee access to the premises where applicable) while any fees are outstanding or the Lessee is in breach of this Agreement. Termination for non-payment does not release the Lessee from outstanding dues (Clause 29). The Lessee shall bear all bank charges arising from declined, failed or dishonoured payments.'),
     ('16. Security Deposit:', 'The Lessee must pay an interest-free security deposit equivalent to two months of the monthly lease rent plus GST upon entering into this Agreement, and the Lessee accordingly has paid the security deposit of Rs. {{DEPOSIT_AMOUNT}} (two months’ rent of Rs. {{DEPOSIT_BASE}} plus GST of Rs. {{DEPOSIT_GST}}) on {{DEPOSIT_DATE}} vide {{DEPOSIT_REF}}. This will be held by the Lessor as security for performance of all the Lessee’s obligations under this agreement.'),
     ('17. Deposit Refund:', 'The security deposit, or any balance after deducting outstanding fees and other costs due to the Lessor, or any of the Lessor’s affiliates or vendors, under this agreement, will be returned to the Lessee within 20 business days after the Lessee has settled its account and has fulfilled all obligations under this agreement.'),
     ('18. Use of the Lessee’s name and address:', 'The Lessee may only carry on business from the Co-working Space in the name of {{COMPANY}}. Should the Lessee choose to use the services provided by the Lessor for an additional company, an additional charge per month and per company name shall apply.'),
     ('19. Use of Co-working Space Address:', 'The Lessee may use the Co-working Space address of the Lessor only in the name of {{COMPANY}}. A No Objection Certificate (NOC) for using the Co-working Space address shall be issued by the Lessor only on a separate written request and only for the purpose stated in the NOC, and shall be valid only up to the period of this agreement. The Lessee is not permitted to sub-lease the space allotted by the Lessor under this agreement to anyone.'),
     ('20. Installations in the Co-working Space:', 'The Lessee must not install any cabling, IT or telecom connections without the Lessor’s prior written consent. As a condition to such consent, the Lessee must permit the Lessor to oversee any installations and to verify that such installations do not interfere with the use of the premises by other lessees or the Lessor.'),
     ('21. Alterations to the Co-working Space:', 'The Lessee shall not make any alterations or additions in the premises without the prior written consent of the Lessor.'),
     ('22. Access:', 'The Lessee will have access to the premises only on working days and not on public holidays, and the timing of entry and exit of the Co-working Space shall be {{WORK_HOURS}} on all working days. If access is required on holidays other than public holidays, it shall be given upon request made 24 hours in advance.'),
     ('23.', 'The Lessee agrees not to smoke in the office nor consume alcoholic beverages in the premises and/or elsewhere in the Co-working Space or any part thereof.'),
     ('24.', 'The Lessee shall utilise, and shall ensure that its employees utilise, the equipment and facilities provided in the premises and in the Co-working Space with due care and caution; the Lessee will be liable for all damage or destruction caused by it or its employees to the equipment and facilities provided in the Co-working Space and in the premises.'),
     ('25. Compliance:', 'The Lessee must comply with all relevant laws and regulations in the conduct of its business. The Lessee must not do anything illegal in connection with its use of the Co-working Space. The Lessee must not do anything that may interfere with the use of the Co-working Space by the Lessor or by others, cause nuisance or annoyance, increase the insurance premiums that the Lessor has to pay, or cause loss or damage to the Lessor (including damage to reputation).'),
     ('26.', 'The Lessee is liable for any damage caused by it or by those in the Co-working Space with the Lessee’s permission or at the Lessee’s invitation, whether express or implied, including but not limited to all employees, contractors, agents or other persons present on the premises. The Lessee agrees to repair any such damage in a proper way and, if the Lessee fails to do so, the Lessor may do so at the Lessee’s expense.'),
     ('27. Termination of the Agreement:', 'Either the Lessor or the Lessee can terminate this agreement at the end date stated in it, or at the end of any extension or renewal period, by giving at least {{NOTICE_PERIOD}} written notice to the other. The Lessee shall not be entitled to terminate this Agreement prior to the expiry of its term (initial, extension or renewal).'),
     ('28. Termination of the agreement by the Lessor:', 'The Lessor may put an end to this agreement immediately without giving any prior notice if (i) the Lessee becomes insolvent, bankrupt, goes into liquidation or becomes unable to pay its debts as they fall due, or (ii) the Lessee is in breach of any of its obligations, including but not limited to payment of the monthly lease rent, or (iii) the Lessee has caused harm or injury, advertently or inadvertently, to others inside the CMRL premises, or (iv) the Lessee has failed to comply with the terms and conditions of this agreement and/or the laws of the State.'),
     ('29. Effect of termination of the agreement by the Lessor:', 'If the Lessor puts an end to the agreement for any reason whatsoever, it does not put an end to any outstanding obligations of the Lessee.'),
     ('30. Handing over of the Premises:', 'The Lessee shall cease to use and occupy the premises on the expiry or sooner termination of this Agreement, remove all its equipment, belongings, articles and things, vacate, and hand over all keys and access cards to the Lessor.'),
     ('31.', 'The Lessee shall remove its fixtures and equipment from the premises, provided that any damage or defacement occasioned to any part of the premises in the course of such removal shall be rectified by the Lessee immediately and at its own expense. If the Lessee fails to do so, the Lessor may do so and the cost will be adjusted against the interest-free security deposit refundable to the Lessee, and if any amount still remains to be recovered it will be recovered by following due legal procedures.'),
     ('32.', 'If the Lessee defaults in vacating the premises when this agreement has ended, the Lessee is responsible for any loss, claim or liability the Lessor incurs as a result of the Lessee’s failure to vacate on time. The Lessor will also be at liberty to remove the articles and belongings of the Lessee from the premises at the risk and cost of the Lessee. The Lessor may, at its discretion, permit the Lessee an extension, subject to a surcharge on the monthly lease rent.'),
     ('33. Force Majeure:', 'In the event the Co-working Space or the premises are destroyed or damaged, at any time, by any event falling within the term “force majeure”, this Agreement shall come to an end on the Lessor giving the Lessee notice in writing to that effect. The Lessor shall, within two weeks of giving notice that this Agreement has come to an end for the reasons aforesaid, refund to the Lessee the Security Deposit and the monthly lease rent paid by the Lessee, after adjusting therefrom all dues under any head for the past period up to the date of occurrence of the event of force majeure and payable by the Lessee under this Agreement.'),
    ]
    for h, t in C2: add(d, f'**{h}** {t}')
    add(d, '**34. Liability and Disclaimer:**', align='l', after=2, keep=True)
    add(d, 'i. The Lessor shall not in any way be responsible for any loss, damage, corruption of data or any loss of information, whether from hardware, software or internet damage, that may occur to the Lessee during the term of this agreement. The Lessor shall not be responsible for any loss, damage or loss of information resulting from communications or data failure including voice, communication and the internet.', indent=0.8, after=3)
    add(d, 'ii. The Lessor shall not be liable for any loss as a result of the Lessor’s failure to provide a service as a result of mechanical breakdown, strike, termination of the Lessor’s interest in the building containing the Co-working Space or otherwise.', indent=0.8)
    add(d, '**35. Execution and Signature**', align='l', after=2, keep=True)
    add(d, 'IN WITNESS WHEREOF, the Parties hereto have duly executed this Co-working Space Sub-Lease Agreement as of the date first written above, thereby acknowledging and agreeing to the terms contained herein.', keep=True)
    add(d, 'This Agreement may be executed in counterparts, each of which shall be deemed an original, and all of which together shall constitute one and the same instrument.', keep=True)
    sign_block(d, 'For the Lessor', 'For the Lessee', '{{LESSOR_NAME}}', '{{LESSOR_DESIGNATION}}', '{{USER_NAME}}', '{{USER_DESIGNATION}}', LESSOR, '{{COMPANY}}')
    # ---- Schedule A
    title(d, 'ANNEXURE – SCHEDULE A').paragraph_format.page_break_before = True
    add(d, 'DESCRIPTION OF CO-WORKING SPACE, AMENITIES AND FACILITIES', bold=True, align='c', after=8)
    add(d, 'This Schedule A forms an integral part of the Co-Working Space Sub-Lease Agreement ({{AGREEMENT_NO}}) executed between M/s. Tamil Nadu Startup and Innovation Mission (StartupTN), hereinafter referred to as the “LESSOR”, and M/s. {{COMPANY}}, hereinafter referred to as the “LESSEE”.')
    head(d, '1. Details of the Allotted Co-Working Space')
    for t in ['Location: 10th Floor, CMRL Head Office Building, Nandanam, Chennai – 600 035.', 'Nature of Allotment: Dedicated co-working seat(s).', 'Seat Number(s): {{SEAT_NOS}}', 'Number of Seats Allotted: {{SEAT_COUNT}}', 'Date of Commencement: {{START_DATE}}', 'Period of Allotment: {{START_DATE}} to {{END_DATE}} ({{TERM_MONTHS}})']: bullet(d, t)
    head(d, '2. Basic Amenities and Facilities')
    add(d, 'The LESSOR shall provide the following basic amenities and facilities to the LESSEE during the subsistence of this Agreement, subject to the applicable rules and regulations of the premises.')
    for h, t in [('2.1. Furniture and Workspace', 'The LESSEE shall be provided with one table and one chair for each allotted co-working seat, along with access to common working areas and basic electrical facilities, subject to availability and operational requirements.'),
        ('2.2. Internet Connectivity', 'The LESSEE shall be provided access to Wi-Fi/internet connectivity available within the co-working premises for official and business purposes, subject to the applicable internet usage and cybersecurity policies.'),
        ('2.3. Restroom Facilities', 'The LESSEE and its authorised personnel shall be permitted to use the common toilet and restroom facilities available within the premises, which shall be maintained in a clean and hygienic condition.'),
        ('2.4. Cafeteria Access', 'The LESSEE shall have access to the common cafeteria facilities available within the premises during the prescribed operating hours. Food, beverages and refreshments shall be available on a cost-to-cost/payment basis and shall not form part of the monthly lease rent.'),
        ('2.5. Administrative Support', 'Basic administrative assistance relating to entry access, Wi-Fi connectivity, electrical facilities, technical support and facility-related enquiries shall be provided, subject to availability.')]:
        add(d, f'**{h}**', align='l', after=1, keep=True); add(d, t)
    head(d, '3. Parking Facilities')
    add(d, 'The LESSEE shall be eligible for parking facilities, subject to availability, allotment and the prevailing parking regulations of the CMRL premises.')
    add(d, '**3.1. Parking Entitlement**', align='l', after=1, keep=True)
    add(d, 'The LESSEE shall be permitted to utilise one (1) two-wheeler parking space OR one (1) four-wheeler/car parking space, subject to the approval of the LESSOR and the building management.')
    add(d, '**3.2. Parking Conditions**', align='l', after=1, keep=True)
    for t in ['Only one category of parking, either two-wheeler or four-wheeler, shall be permitted against the approved allotment.', 'Parking shall be restricted to designated areas identified by the LESSOR / building management.', 'Vehicle details shall be registered with the authorised security personnel wherever required.', 'The LESSEE shall comply with all applicable parking, safety and security regulations.', 'The LESSOR shall not be responsible for any loss, theft or damage to vehicles or belongings kept therein, except to the extent liability cannot lawfully be excluded.']: bullet(d, t)
    head(d, '4. Security and Access Protocols')
    for h, t in [('4.1. Entry and Exit', 'The LESSEE and its authorised employees shall comply with the security and access-control procedures prescribed by the LESSOR and CMRL authorities.'),
        ('4.2. Identification and Access Cards', 'All personnel shall carry valid identification and produce access cards or entry passes wherever required. Access credentials shall not be transferred to unauthorised persons.'),
        ('4.3. Visitor Management', 'Visitors shall be permitted entry only after complying with the applicable visitor registration and security verification procedures. The LESSEE shall be responsible for ensuring that its visitors comply with the premises regulations.'),
        ('4.4. Security Compliance', 'The LESSEE shall comply with fire safety, emergency evacuation, building security, access restrictions and other safety instructions issued by the LESSOR or competent authorities.'),
        ('4.5. Working Hours', 'Access to the premises shall be governed by Clause 22 of the Agreement. Any access outside the prescribed working hours shall require prior approval in accordance with the Agreement.')]:
        add(d, f'**{h}**', align='l', after=1, keep=True); add(d, t)
    head(d, '5. General Conditions')
    for t in ['5.1. All amenities and facilities provided under this Schedule shall be used exclusively for lawful business purposes.', '5.2. The LESSEE shall exercise reasonable care while using furniture, equipment, common facilities and other infrastructure provided by the LESSOR.', '5.3. Any damage caused by the LESSEE, its employees or authorised visitors shall be dealt with in accordance with the provisions of the Agreement.', '5.4. The provision of amenities and facilities shall remain subject to the terms of the Head Lease, CMRL building regulations and applicable laws.', '5.5. Additional facilities or services not expressly covered under this Schedule may be provided subject to availability, prior approval and applicable charges.']:
        add(d, t, after=3)
    # ---- Schedule B
    title(d, 'ANNEXURE – SCHEDULE B').paragraph_format.page_break_before = True
    add(d, 'LEASE RENT, SECURITY DEPOSIT AND PAYMENT TERMS', bold=True, align='c', after=8)
    add(d, 'This Schedule B forms an integral part of the Co-Working Space Sub-Lease Agreement ({{AGREEMENT_NO}}) executed between the LESSOR and the LESSEE and shall govern the financial terms applicable to the allotted co-working space.')
    head(d, '1. Monthly Lease Rent')
    add(d, 'The LESSEE agrees to pay the monthly lease rent for the allotted co-working seat(s) at the rate approved by the LESSOR.')
    table(d, [['Particulars', 'Amount'], ['Location', 'Chennai'], ['Monthly lease rent per seat', '₹{{RENT_PER_SEAT}}'], ['Number of seats allotted', '{{SEAT_COUNT}}'], ['Total monthly lease rent', '₹{{MONTHLY_RENT}}'], ['Applicable GST', '18% (₹{{MONTHLY_GST}})'], ['Total monthly amount payable', '₹{{MONTHLY_TOTAL}}']], [9, 6], header=True)
    add(d, 'The above rate is based on the StartupTN Co-Working Space Costing Details and is exclusive of GST. {{CONCESSION_NOTE}}', before=6)
    head(d, '2. Security Deposit')
    add(d, '2.1. The LESSEE shall pay an interest-free refundable security deposit equivalent to two (2) months of the applicable monthly lease rent, plus GST, in accordance with Clause 16 of the Agreement. The security deposit paid by the LESSEE is Rs. {{DEPOSIT_AMOUNT}} (two months’ rent of Rs. {{DEPOSIT_BASE}} plus GST of Rs. {{DEPOSIT_GST}}).', after=3)
    add(d, '2.2. The security deposit shall be paid at the time of execution of the Agreement.', after=3)
    add(d, '2.3. The security deposit shall be refunded within twenty (20) business days after settlement of all outstanding dues and fulfilment of the LESSEE’s obligations, subject to permissible deductions under the Agreement.')
    head(d, '3. Payment Terms')
    for t in ['3.1. The monthly lease rent shall be payable in advance on or before the first day of every calendar month, irrespective of the actual utilisation of the allotted co-working space.', '3.2. Payments shall be made through the StartupTN visitor portal, bank transfer or any other payment mode approved by the LESSOR.', '3.3. The LESSOR shall issue invoices electronically with a Digital Signature Certificate (DSC) or through duly signed invoices.', '3.4. The LESSEE shall be responsible for payment of applicable GST and other statutory charges, if any.', '3.5. Tax Deducted at Source (TDS), wherever applicable, shall be deducted and remitted in accordance with the Income Tax Act, 1961, and the relevant certificates shall be furnished to the LESSOR on a quarterly basis, as provided in the Agreement.']: add(d, t, after=3)
    head(d, '4. Concessions and Additional Charges')
    for t in ['4.1. Eligible StartupTN Smart Card holders may avail a 20% concession on the final approved rates, subject to verification of eligibility and approval by the LESSOR.', '4.2. Any additional services, facilities, meeting rooms, conference halls or other chargeable amenities availed by the LESSEE shall be billed separately at the rates approved by the LESSOR.', '4.3. Food and refreshments purchased from the cafeteria shall be payable separately by the LESSEE.']: add(d, t, after=3)
    head(d, '5. Delay in Payment')
    add(d, '5.1. No default interest is charged on delayed payment. If the monthly lease rent is not paid by the due date, the LESSOR may terminate the booking and request the LESSEE to vacate the allotted co-working space, as provided in Clause 15 of the Agreement.', after=3)
    add(d, '5.2. Any bank charges arising from declined, failed or dishonoured payments shall be borne by the LESSEE in accordance with the Agreement.', after=3)
    add(d, '5.3. The LESSOR reserves the right to take appropriate action in accordance with the provisions of the Agreement in the event of continued payment default.')
    head(d, '6. Revision of Lease Rent')
    add(d, 'The monthly lease rent may be revised at the time of renewal of the Agreement, subject to the prevailing approved rates and the terms and conditions stipulated by the LESSOR.')
    head(d, '7. General Financial Conditions')
    for t in ['7.1. All payments shall be made to the bank account officially designated by the LESSOR.', '7.2. The security deposit shall not be adjusted against monthly lease rent without the prior written approval of the LESSOR.', '7.3. Any outstanding dues payable by the LESSEE upon expiry or termination of the Agreement shall be settled in accordance with the relevant provisions of the Agreement.']: add(d, t, after=3)
    add(d, 'This is a computer-generated agreement issued through the StartupTN Visitor Management System (Agreement No. {{AGREEMENT_NO}}). The Lessee’s signature and seal have been affixed from the images uploaded by the Lessee. The authenticity of this agreement can be confirmed with StartupTN by quoting the Agreement No.', align='c', size=8.5, before=14, italic=True)
    d.save('Sub_Lease_Agreement_TEMPLATE.docx')

short(); long_()
