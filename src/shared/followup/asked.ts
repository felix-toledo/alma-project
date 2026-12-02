// Whether the person plainly asked to be told or to have something watched (spec 035 AC-10.5, BR-22). Conservative: a doubt is "no".
// Rioplatense and neutral Spanish, and English. Accents are kept: "seguí" asks, "segui" (I followed) does not.
const ASKS =
  /(?<![\p{L}\p{N}])(?:avis[aá](?:me|nos)|me avis[aá]s?|avis[aá] (?:cuando|si)|f[ií]jate (?:si|cuando)|segu[ií]me|seguí|cuando (?:te |me )?(?:conteste|responda|llegue)|(?:estate|quedate) (?:atent[oa]|pendiente)|tell me (?:when|if|as soon)|let me know|keep me (?:posted|updated)|keep an eye|keep (?:watching|checking)|watch (?:for|out for|until|whether|if)|notify me|ping me)(?![\p{L}\p{N}])/iu

/** The text of the person's last message in the conversation. */
export const plainlyAsks = (lastMessage: string | undefined): boolean => lastMessage !== undefined && ASKS.test(lastMessage)
