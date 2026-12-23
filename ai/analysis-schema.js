// ============================================================
// ELVIN AI ANALYSIS SCHEMA
// ============================================================
// Strict JSON schema for the Claude structured output:
// every object has additionalProperties:false and lists all of
// its properties in "required"; unknown values are null.
// construction.* values are fixed so the Wardrobe Engine can use
// them directly; interior is converted by engine/interior-from-ai.js.
// ============================================================

const nullableNumber = { type: ["number", "null"] };

// Claude structured outputs reject an enum on a ["string","null"] type,
// so a nullable choice is written as anyOf: [string enum, null].
const nullableEnum = values => ({
  anyOf: [{ type: "string", enum: values }, { type: "null" }]
});

const TOP_TYPES = nullableEnum(["inset", "overlay"]);
const BOTTOM_TYPES = nullableEnum(["inset", "full_width"]);
const SIDE_PANELS = nullableEnum(["full_height", "on_bottom"]);
// What stands in an opening besides shelves.
export const OPENING_CONTENTS = ["empty", "rod", "drawers"];

const INTERIOR_SCHEMA = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    size_reference: { type: "string", enum: ["clear", "axis", "outer", "unknown"] },
    shelf_front_setback_mm: nullableNumber,
    sections: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          width_mm: nullableNumber,
          openings: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                height_mm: nullableNumber,
                content: { type: "string", enum: OPENING_CONTENTS },
                rod_from_top_mm: nullableNumber,
                drawers_count: nullableNumber,
                subsections: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    properties: { width_mm: nullableNumber },
                    required: ["width_mm"]
                  }
                }
              },
              required: ["height_mm", "content", "rod_from_top_mm", "drawers_count", "subsections"]
            }
          }
        },
        required: ["width_mm", "openings"]
      }
    }
  },
  required: ["size_reference", "shelf_front_setback_mm", "sections"]
};

// Overlay facades: columns left -> right, rows bottom -> top.
const FACADES_LAYOUT_SCHEMA = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    columns: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          width_mm: nullableNumber,
          rows: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                height_mm: nullableNumber,
                kind: { type: "string", enum: ["door", "drawer"] }
              },
              required: ["height_mm", "kind"]
            }
          }
        },
        required: ["width_mm", "rows"]
      }
    }
  },
  required: ["columns"]
};

// One carcass of a multi-module order. null = same as the project.
const MODULE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: ["string", "null"] },
    width_mm: nullableNumber,
    height_mm: nullableNumber,
    depth_mm: nullableNumber,
    furniture_type: { type: ["string", "null"] },
    material: { type: ["string", "null"] },
    facade_material: { type: ["string", "null"] },
    top_type: TOP_TYPES,
    bottom_type: BOTTOM_TYPES,
    side_panels: SIDE_PANELS,
    interior: INTERIOR_SCHEMA,
    facades_layout: FACADES_LAYOUT_SCHEMA
  },
  required: ["name", "width_mm", "height_mm", "depth_mm", "furniture_type", "material", "facade_material", "top_type", "bottom_type", "side_panels", "interior", "facades_layout"]
};

export const RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,

  properties: {
    status: {
      type: "string",
      enum: [
        "needs_clarification",
        "ready"
      ]
    },

    summary: {
      type: "string"
    },

    project: {
      type: "object",
      additionalProperties: false,

      properties: {
        name: {
          type: ["string", "null"]
        },

        furniture_type: {
          type: ["string", "null"]
        },

        width_mm: {
          type: ["number", "null"]
        },

        height_mm: {
          type: ["number", "null"]
        },

        depth_mm: {
          type: ["number", "null"]
        },

        sections_description: {
          type: ["string", "null"]
        },

        material: {
          type: ["string", "null"]
        },

        back_panel: {
          type: ["string", "null"]
        },

        // Other materials of the same order; null = not stated on the drawing.
        facade_material: {
          type: ["string", "null"]
        },

        facade_thickness_mm: {
          type: ["number", "null"]
        },

        back_material: {
          type: ["string", "null"]
        },

        material_thickness_mm: {
          type: ["number", "null"]
        },

        construction: {
          type: "object",
          additionalProperties: false,
          properties: {
            // Fixed values: the Wardrobe Engine understands only these.
            top_type: TOP_TYPES,
            bottom_type: BOTTOM_TYPES,
            support_type: nullableEnum(["plinth", "legs", "none"]),
            plinth_height_mm: { type: ["number", "null"] },
            plinth_setback_mm: { type: ["number", "null"] },
            plinth_type: nullableEnum(["dsp", "plastic"]),
            back_panel_type: nullableEnum(["overlay", "groove", "rebate", "dsp", "none"]),
            back_groove_offset_mm: { type: ["number", "null"] },
            facade_type: nullableEnum(["overlay", "inset", "none"]),
            side_panels: SIDE_PANELS,
            depth_includes_facade: { type: ["boolean", "null"] },
            fillers: {
              type: ["object", "null"],
              additionalProperties: false,
              properties: {
                left_mm: { type: ["number", "null"] },
                right_mm: { type: ["number", "null"] },
                top_mm: { type: ["number", "null"] }
              },
              required: ["left_mm", "right_mm", "top_mm"]
            },
            interior: INTERIOR_SCHEMA,
            facades_layout: FACADES_LAYOUT_SCHEMA
          },
          required: ["top_type","bottom_type","support_type","plinth_height_mm","plinth_setback_mm","plinth_type","back_panel_type","back_groove_offset_mm","facade_type","side_panels","depth_includes_facade","fillers","interior","facades_layout"]
        },

        // Separate carcasses standing side by side, left -> right.
        // Empty array = the order is one carcass.
        modules: { type: "array", items: MODULE_SCHEMA }
      },

      required: [
        "name",
        "furniture_type",
        "width_mm",
        "height_mm",
        "depth_mm",
        "sections_description",
        "material",
        "back_panel",
        "facade_material",
        "facade_thickness_mm",
        "back_material",
        "material_thickness_mm",
        "construction",
        "modules"
      ]
    },

    warnings: {
      type: "array",
      items: {
        type: "string"
      }
    },

    questions: {
      type: "array",

      items: {
        type: "object",
        additionalProperties: false,

        properties: {
          id: {
            type: "string"
          },

          title: {
            type: "string"
          },

          question: {
            type: "string"
          },

          options: {
            type: "array",

            items: {
              type: "object",
              additionalProperties: false,

              properties: {
                label: {
                  type: "string"
                },

                value: {
                  type: "string"
                },

                recommended: {
                  type: "boolean"
                }
              },

              required: [
                "label",
                "value",
                "recommended"
              ]
            }
          }
        },

        required: [
          "id",
          "title",
          "question",
          "options"
        ]
      }
    }
  },

  required: [
    "status",
    "summary",
    "project",
    "warnings",
    "questions"
  ]
};

// ============================================================
// Schema sent to Claude
// ============================================================
// Claude structured outputs allow at most 16 parameters with union
// types (type arrays or anyOf). RESPONSE_SCHEMA has far more nullable
// fields, so the schema sent to Claude replaces a nullable number,
// string or choice with a single type and a stand-in value for
// "unknown"; restoreNulls() turns the stand-ins back into null, so the
// rest of the code still sees RESPONSE_SCHEMA. Nullable objects and
// booleans stay nullable (only a handful of them).
export const UNKNOWN_NUMBER = -1;
export const UNKNOWN_STRING = "";
export const UNKNOWN_CHOICE = "unknown";

function nullableScalar(s) {
  if (s.anyOf) {
    const nonNull = s.anyOf.filter(x => x.type !== "null");
    if (nonNull.length === 1 && nonNull[0].type === "string" && nonNull[0].enum) return { kind: "choice", values: nonNull[0].enum };
    return null;
  }
  if (Array.isArray(s.type) && s.type.length === 2 && s.type.includes("null")) {
    const t = s.type.find(x => x !== "null");
    if (t === "number") return { kind: "number" };
    if (t === "string") return { kind: "string" };
  }
  return null;
}

export function toClaudeSchema(s) {
  if (!s || typeof s !== "object") return s;
  const scalar = nullableScalar(s);
  if (scalar?.kind === "number") return { type: "number", description: `${UNKNOWN_NUMBER} якщо невідомо` };
  if (scalar?.kind === "string") return { type: "string", description: `"${UNKNOWN_STRING}" якщо невідомо` };
  if (scalar?.kind === "choice") return { type: "string", enum: [...scalar.values, UNKNOWN_CHOICE] };
  const out = { ...s };
  if (s.properties) out.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, toClaudeSchema(v)]));
  if (s.items) out.items = toClaudeSchema(s.items);
  return out;
}

export function restoreNulls(value, s = RESPONSE_SCHEMA) {
  if (!s || typeof s !== "object" || value === null || value === undefined) return value;
  const scalar = nullableScalar(s);
  if (scalar?.kind === "number") return value === UNKNOWN_NUMBER ? null : value;
  if (scalar?.kind === "string") return value === UNKNOWN_STRING ? null : value;
  if (scalar?.kind === "choice") return value === UNKNOWN_CHOICE ? null : value;
  if (Array.isArray(value)) return s.items ? value.map(v => restoreNulls(v, s.items)) : value;
  if (typeof value === "object" && s.properties) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, s.properties[k] ? restoreNulls(v, s.properties[k]) : v]));
  }
  return value;
}

export const CLAUDE_SCHEMA = toClaudeSchema(RESPONSE_SCHEMA);
