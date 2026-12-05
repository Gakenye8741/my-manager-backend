
import { Resend } from "resend";
import dotenv from "dotenv";

dotenv.config();

const resend = new Resend(process.env.RESEND_API_KEY);

export const sendNotificationEmail = async (
  email: string,
  subject: string,
  firstName: string | null,
  message: string,
  html?: string
): Promise<boolean> => {
  try {
    const defaultHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <title>GNH Command</title>
        </head>

        <body style="margin:0;padding:0;background-color:#f4f5f7;font-family:'Segoe UI',Arial,sans-serif;color:#14171a;">

          <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
            GNH Command - Your Personal Life, Finance & Engineering Command Center.
          </div>

          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f5f7;padding:35px 15px;">
            <tr>
              <td align="center">

                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">

                  <tr>
                    <td style="background-color:#0B0B0B;padding:30px;text-align:center;">

                      <h1 style="margin:0;font-size:27px;font-weight:700;color:#ffffff;letter-spacing:1px;">
                        GNH <span style="color:#C9A24D;">Command</span>
                      </h1>

                      <p style="margin:10px 0 0;color:#d1d5db;font-size:13px;letter-spacing:0.5px;">
                        YOUR PERSONAL LIFE, FINANCE & ENGINEERING COMMAND CENTER
                      </p>

                    </td>
                  </tr>

                  <tr>
                    <td style="padding:35px 30px;">

                      <h2 style="margin:0 0 18px;font-size:21px;color:#14171a;">
                        Hello ${firstName ?? "User"},
                      </h2>

                      <div style="font-size:15px;line-height:1.8;color:#52525b;">
                        ${message}
                      </div>

                    </td>
                  </tr>

                  <tr>
                    <td style="padding:22px 30px;background-color:#fafafa;border-top:1px solid #eeeeee;text-align:center;">

                      <p style="margin:0 0 8px;font-size:13px;color:#52525b;">
                        Designed to help you plan, focus, build and stay in control.
                      </p>

                      <p style="margin:0;font-size:12px;color:#9ca3af;">
                        © ${new Date().getFullYear()} GNH Command · Gakenye Ndiritu.
                      </p>

                      <p style="margin:10px 0 0;font-size:11px;color:#9ca3af;">
                        This is an automated notification. Please do not reply to this email.
                      </p>

                    </td>
                  </tr>

                </table>

              </td>
            </tr>
          </table>

        </body>
      </html>
    `;

    const { data, error } = await resend.emails.send({
      from: `GNH Command <${process.env.EMAIL_SENDER}>`,
      to: [email],

      // Redirect incoming replies away from your active inbox
      replyTo: "no-reply@gakenye-ndiritu.co.ke",

      subject,
      text: message,
      html: html ? html : defaultHtml,
    });

    if (error) {
      console.error(
        `[MAILER FAILURE] Failed to send GNH Command email to ${email}`,
        error
      );

      return false;
    }

    console.log(
      `[MAILER SUCCESS] GNH Command email sent successfully to ${email}. ID: ${data?.id}`
    );

    return true;
  } catch (error) {
    console.error(
      `[MAILER EXCEPTION] Unexpected error sending GNH Command email to ${email}`,
      error
    );

    return false;
  }
};
