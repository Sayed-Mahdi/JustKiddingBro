// Facts only the operator can supply. The release check refuses to deploy while any is empty.
export const operator = {
  name: "",
  contact: "shakir.jkb2026@gmail.com",
  minimumAge: 18,
  governingLaw: "",
  effective: "",
};
export const legalReady = Object.values(operator).every(Boolean);
