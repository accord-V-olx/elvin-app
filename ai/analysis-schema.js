// ============================================================
// ELVIN AI ANALYSIS SCHEMA
// ============================================================
// Strict JSON schema of the analysis. Claude gets it as text in the
// prompt and ai/read-answer.js checks the answer (it is not sent as a
// structured output: Claude refuses big schemas with 400):
// every object has additionalProperties:false and lists all of
// its properties in "required"; unknown values are null.
// construction.* values are fixed so the Wardrobe Engine can use
// them directly; interior is converted by engine/interior-from-ai.js.
// ============================================================

const nullableNumber = { type: ["number", "null"] };

// A nullable choice: anyOf [string enum, null].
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
