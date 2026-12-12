// Facts only the operator can supply. The release check refuses to deploy while any is empty.
export const operator = {
  name: "Shakir Shaikh",
  contact: "shakir.jkb2026@gmail.com",
  minimumAge: 18,
  governingLaw: "New Jersey, United States",
  effective: "December 12, 2026",
};
export const legalReady = Object.values(operator).every(Boolean);
