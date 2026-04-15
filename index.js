// handle inbound reps and tanks
// var <<LOCALDOMAIN>> and <<LOCALBRAND>> handled separately

app.post('/api/postmark/webhook', async (req, res) => {

  //authentication removed in public rep
  
  let From;
  try {
    const { To, From: FromEmail, TextBody } = req.body;
    From = FromEmail;

    const randomCode = extractRandomCodeFromEmail(To);

    //debug: console.log(`Incoming email from: ${From}, To: ${To}`);
    //console.log(`Extracted Random Code: ${randomCode}`);

    if (!randomCode) {
      if (From) {
        await sendReturnEmailNotFound(From);
      }
      return res.status(200).send({ result: "error", message: "Invalid email format or code not found" });
    }

    const { realEmail, realEmailLangCode, leadReference, leadOriginBrand, timestamp } = await getRealEmail(randomCode);
    //debug: console.log(`Fetched Real Email Data:`, { realEmail, realEmailLangCode, leadReference, leadOriginBrand, timestamp });

    if (realEmail && From) {
      const isValidTimestamp = isValidEmailTimestamp(timestamp);
      if (isValidTimestamp) {
        await forwardEmail(realEmail, realEmailLangCode, leadReference, leadOriginBrand, TextBody, From);
        await sendReturnEmailConfirmation(From);
        res.status(200).send({ result: "success", message: "Email successfully forwarded" });
      } else {
        await sendReturnEmailExpired(From);
        res.status(200).send({ result: "error", message: "Inbound email is not within the validity period" });
      }
    } else {
      if (From) {
        await sendReturnEmailNotFound(From);
      }
      res.status(200).send({ result: "error", message: "Recipient email not found" });
    }
  } catch (error) {
    if (From) {
      await sendReturnEmailNotFound(From);
    }
    res.status(500).send({ result: "error", message: "Something went wrong" });
  }
});

function extractEmail(to) {
  const emailMatch = to.match(/<([^>]+)>/);
  return emailMatch ? emailMatch[1].trim() : to.trim(); // Return the email part, trimming whitespace
}

function extractRandomCodeFromEmail(email) {
  const cleanedEmail = extractEmail(email); // Extract just the email
  const localPart = cleanedEmail.split('@')[0]; // Get the part before '@'

  // Check if the email starts with 'lg.inbound'
  if (!localPart.startsWith('lg.inbound')) {
    return null; // Return null if it doesn't start with right prefic
  }

  // If it contains '+', extract the part after it
  if (localPart.includes('+')) {
    const code = localPart.split('+')[1]; // Get the part after '+'
    return code ? code : null; // Return null if nothing after '+'
  }

  return null; // Return null if '+' is not found
}

async function getRealEmail(randomCode) {
  const userSnapshots = await fst.collection("incomingEmailHandler").where('randomCode', '==', randomCode).limit(1).get();

  if (!userSnapshots.empty) {
    const docData = userSnapshots.docs[0].data();
    const { realEmail, realEmailLangCode, leadReference, leadOriginBrand, timestamp } = docData;
    return { realEmail, realEmailLangCode, leadReference, leadOriginBrand, timestamp };
  } else {
    return { realEmail: null };
  }
}

function isValidEmailTimestamp(timestamp) {
  const maxTimestampAge = moment.duration(7, 'days');
  const emailTimestamp = moment(timestamp.toDate());
  const currentTimestamp = moment();
  const timestampAge = moment.duration(currentTimestamp.diff(emailTimestamp));
  return timestampAge.asDays() <= 7;
}

async function forwardEmail(realEmail, realEmailLangCode, leadReference, leadOriginBrand, textBody, From) {
  const fromAddress = 'noreply@<<LOCALDOMAIN>>';
  let lang;
  let lego;
  let logo;

  if(realEmailLangCode === "NO"){
      logo = "VIKTIG";
      lang = `Denne e-posten er sendt fra en ekstern part angående forespørselen din ${leadReference}. Ta forholdsregler når du klikker på lenker og kommuniserer med leverandøren. Vær forsiktig med å dele sensitiv informasjon og verifiser ektheten til avsenderen før du fortsetter kommunikasjonen. Hvis du mener at e-postinnholdet er skadelig eller phishing, vennligst rapporter det til security@<<LOCALDOMAIN>> og ikke svar på denne e-mailen.`;
      lego = "Vedr.";
    } else if(realEmailLangCode === "SE"){
      logo = "VIKTIGT";
      lang = `Detta e-postmeddelande har skickats från en extern part angående din begäran ${leadReference}. Vidta försiktighetsåtgärder när du klickar på länkar och kommunicerar med leverantören. Var försiktig med att dela känslig information och verifiera avsändarens äkthet innan du fortsätter kommunikationen. Om du tror att e-postinnehållet är skadligt eller nätfiske, vänligen rapportera det till security@<<LOCALDOMAIN>> och svara inte på detta mejl.`;    
      lego = "Gällande";
    } else if(realEmailLangCode === "DK"){
      logo = "VIGTIGT";
      lang = `VIGTIGT: Denne e-mail er blevet sendt fra en ekstern part vedrørende din anmodning ${leadReference}. Tag forholdsregler, når du klikker på links og kommunikerer med udbyderen. Vær forsigtig med at dele følsomme oplysninger og verificer afsenderens ægthed, før du fortsætter kommunikationen. Hvis du mener, at e-mail-indholdet er skadeligt eller et phishing-forsøg, bedes du rapportere det til security@<<LOCALDOMAIN>> og ikke svar på denne mail.`;
      lego = "Vedr.";
    } else {
      logo = "CAUTION";
      lang = `This email has been sent from an external party regarding your request ${leadReference}. Take precautions when clicking links and communicating with the provider. Be careful about sharing sensitive information and verify the authenticity of the sender before continuing the communication. If you believe the e-mail content is harmful or a phishing attempt, please report it to security@<<LOCALDOMAIN>> and do not reply to this email.`;
      lego = "Regarding";
    }

  const forwardRequest = {
    From: fromAddress,
    To: realEmail,
    ReplyTo: From,
    Subject: `${lego} ${leadReference} - ${leadOriginBrand}`,
    TextBody: lang + " " + textBody,
    HtmlBody: `<p class="v1MsoNormal" style="background: darkred"><span style="font-family: Arial,sans-serif; color: white;font-size:14px;"><strong>${logo}</strong>: ${lang}</span></p><br><p>${textBody}</p>`
  };

  await pmclient.sendEmail(forwardRequest);
}

async function sendReturnEmailExpired(returnEmail) {
  const fromAddress = 'noreply@<<LOCALDOMAIN>>';
  const currStampDDMMIA = moment().format("DD.MM.YYYY HH:mm");

  const forwardRequest = {
    From: fromAddress,
    To: returnEmail,
    Subject: "Email not accepted",
    TextBody: "This email address has expired. Please try contacting the customer in another way. Timestamp: " + currStampDDMMIA + " CET",
    HtmlBody: "This email address has expired. Please try contacting the customer in another way. Timestamp: " + currStampDDMMIA + " CET",
  };

  await pmclient.sendEmail(forwardRequest);
}

async function sendReturnEmailConfirmation(returnEmail) {
  const fromAddress = 'noreply@<<LOCALDOMAIN>>';
  const currStampDDMM = moment().format("DD.MM.YYYY HH:mm");

  const forwardRequest = {
    From: fromAddress,
    To: returnEmail,
    Subject: "Your email is processed",
    TextBody: "We has successfully received, processed and forwarded your email to the customer. Timestamp: " + currStampDDMM + " CET",
    HtmlBody: "We has successfully received, processed and forwarded your email to the customer. Timestamp: " + currStampDDMM + " CET",
  };

  await pmclient.sendEmail(forwardRequest);
}

async function sendReturnEmailNotFound(returnEmail) {
  const fromAddress = 'noreply@<<LOCALDOMAIN>>';

  const forwardRequest = {
    From: fromAddress,
    To: returnEmail,
    Subject: "Email not accepted",
    TextBody: "This email address is not found. Please try again or contact us for assistance.",
    HtmlBody: "This email address is not found. Please try again or contact us for assistance.",
  };

  await pmclient.sendEmail(forwardRequest);
}
