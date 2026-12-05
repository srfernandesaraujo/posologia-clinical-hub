import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { callAI } from "../_shared/ai-provider.ts";
import { sanitizeAndLintSteps, shuffleIndexedQuestions, avisosDeAlternativas, validarDesafiosIA } from "../_shared/simulator-quality.ts";
import { ETAPAS_CADEIA, validateCadeiaCase } from "../_shared/cadeia-suprimentos-quality.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const SIMULATOR_PROMPTS: Record<string, string> = {
  // ===================== CLÍNICOS =====================
  prm: `Gere um caso clínico COMPLETO para o Simulador de PRM (Problemas Relacionados a Medicamentos).
O caso deve conter:
- scenario: uma breve descrição do cenário clínico (1-2 frases resumindo o caso)
- patient: { name, age, weight, height, sex }
- history: { diseases (array), mainComplaint, allergies (array), creatinineClearance (number or null), vitalSigns: { bp, hr, temp, spo2 } }
- prescription: array de { drug, dose, route, frequency }
- answers: array de { drugIndex (0-based), hasPRM (boolean), type (string: "Seguranca"|"Efetividade"|"Indicacao"|"Adesao"|null), justification (string) }
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo do caso

Inclua pelo menos 2 PRMs reais baseados em evidências. Varie entre idosos, pediatria, gestantes, polimedicados e comorbidades. Use farmacologia realista.`,

  antimicrobianos: `Gere um caso clínico COMPLETO para o Simulador de Antimicrobial Stewardship.
O caso deve conter:
- scenario: uma breve descrição do cenário clínico (1-2 frases resumindo o caso)
- patient: { name, age, weight, comorbidities (array), allergies (array), vitalSigns: { bp, hr, temp, spo2 } }
- day1: { clinicalDescription, suspectedDiagnosis }
- day3: { evolution, cultureResult, organism, antibiogram: array de { antibiotic, result ("S"|"R"), mic (string) } }
- expectedDay1: { antibiotics (array of strings), cultures (array of strings), justification }
- expectedDay3: { action ("descalonar"|"manter"|"trocar"), newAntibiotic (string or null), stopAntibiotics (array), justification }
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Use patógenos reais, antibiogramas coerentes. Varie entre ITU, PAC, infecção de pele, meningite, etc.`,

  tdm: `Gere um caso clínico COMPLETO para o Simulador de TDM (Monitoramento Terapêutico de Fármacos).
O caso deve conter:
- scenario: uma breve descrição do cenário clínico (1-2 frases resumindo o caso)
- patient: { name, age, weight, sex, serumCreatinine, creatinineClearance }
- infection: descrição da infecção/indicação
- currentPrescription: { drug, dose, interval, route }
- tdmResult: { troughLevel (number), peakLevel (number or null), unit (string) }
- therapeuticRange: { troughMin, troughMax, peakMin (or null), peakMax (or null) }
- expected: { newDose, newInterval, holdDose (boolean), justification }
- pharmacokineticData: { halfLife, vd, elimination } para gráfico
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Use fármacos como Vancomicina, Gentamicina, Fenitoína, Lítio, Digoxina. Varie cenários.`,

  acompanhamento: `Gere um caso clínico COMPLETO para o Simulador de Acompanhamento Farmacoterapêutico.
O caso deve conter:
- scenario: uma breve descrição do cenário clínico (1-2 frases resumindo o caso)
- patient: { name, age, diagnoses (array) }
- consultations: array de pelo menos 3 consultas, cada uma com:
  - month: número do mês (0, 3, 6)
  - symptoms: descrição clínica
  - labs: objeto com marcadores { name, value, unit, target, status ("normal"|"high"|"low") }
  - currentPrescription: array de { drug, dose, frequency }
  - expected: { actions: array de { drug, action ("manter"|"aumentar"|"reduzir"|"suspender"|"adicionar"), newDose (or null), justification } }
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Use doenças crônicas reais: DM2, HAS, dislipidemia, hipotireoidismo, IC, asma. Exames coerentes.`,

  "prontuario-fhir": `Gere um caso clínico longitudinal COMPLETO para o Simulador de Prontuário Eletrônico (2 a 3 encontros/consultas ao longo do tempo).
NÃO gere JSON no formato FHIR — gere apenas o formato "amigável" abaixo; a conversão para FHIR é feita depois por código determinístico.
O caso deve conter:
- patient: { name, birthDateDescription (ex: "12/05/1958 (67 anos)"), gender ("male"|"female"), diagnosis (resumo curto para o card) }
- problems: array de { id, display, icd10Code (código CID-10 real), onsetDescription, status ("active"|"resolved"|"inactive") }
- medications: array de medicamentos JÁ em uso no início (pode ser vazio), cada um { id, drug, atcCode (código ATC real), dose, route, frequency, status: "active" }
- baselineObservations: array de exames já conhecidos antes do 1º encontro (pode ser vazio), cada um { id, name, loincCode (código LOINC real), value (number), unit, referenceRange, interpretation ("normal"|"high"|"low"|"critical") }
- encounters: array de 2 a 3 objetos, cada um com:
  - id, index, label (ex: "Consulta inicial", "Retorno em 14 dias"), dateDescription
  - narrative: texto clínico do que acontece nesta consulta
  - vitals: objeto { "PA": "...", "FC": "...", ... }
  - resultsRevealed: array de LabObservation (resultados que "chegam" nesta consulta, referentes a exames pedidos na consulta anterior)
  - availableOrders: array de 3-5 opções de exame { id, name, loincCode, category, rationale }
  - idealOrderIds: array com os ids do availableOrders que são clinicamente indicados agora
  - availablePrescribingOptions: array de 3-4 opções de conduta { id, label, drug, atcCode (se iniciar/trocar), dose, frequency, action ("manter"|"iniciar"|"aumentar"|"reduzir"|"suspender"|"trocar"), replacesDrug (se trocar), rationale }
  - idealPrescribingOptionId: id da opção correta
  - educationalNote: explicação pedagógica do porquê da conduta ideal
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Use códigos ICD-10, ATC e LOINC REAIS e coerentes com o cenário. Crie uma progressão clínica com sentido: resultado que muda a conduta entre consultas (ex: função renal, cultura, INR). Varie entre doenças crônicas (HAS, DM2, hipotireoidismo) e agudas (ITU, pneumonia) tratadas ao longo do tempo.`,

  insulina: `Gere um caso clínico COMPLETO para o Simulador de Dose de Insulina (Koda-Kimble).
O caso deve conter:
- scenario: uma breve descrição do cenário clínico (1-2 frases resumindo o caso)
- patient: { name, age, weight, sex, diagnosis, hba1c, fastingGlucose, bp, lipidProfile: { ldl, hdl, tg }, clinicalSummary }
- glycemicProfile: array de 4 números (07h, 12h, 17h, 23h em mg/dL)
- initialTDD: dose total diária sugerida (0.45 * peso)
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Varie entre DM1 e DM2, diferentes perfis glicêmicos, comorbidades variadas.`,

  "bomba-infusao": `Gere um caso clínico COMPLETO para o Simulador de Bomba de Infusão.
O caso deve conter:
- patient: { name, age, weight, sex, diagnosis, clinicalContext }
- scenario: descrição do cenário clínico
- drugName: nome da droga (ex: "Noradrenalina", "Dopamina", "Fentanil", "Dobutamina", "Midazolam")
- mode: "simple" | "dose_weight" | "bolus"
- targetRate: taxa alvo em mL/h
- targetDose: dose alvo em mcg/kg/min
- targetBolus: volume do bolus em mL (ou null)
- totalVolume: volume total (mL)
- expectedActions: array de strings com ações corretas
- clinicalTip: dica farmacológica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "desmame-benzo": `Gere um caso clínico COMPLETO para o Simulador de Desmame de Benzodiazepínicos (Protocolo de Ashton).
O caso deve conter:
- scenario: uma breve descrição do cenário clínico (1-2 frases resumindo o caso)
- patient: { name, age, sex, diagnosis, clinicalContext }
- drugName: nome do BZD atual ("Alprazolam", "Clonazepam", "Lorazepam", "Bromazepam", "Diazepam", "Nitrazepam", "Flunitrazepam", "Midazolam")
- dailyDose: dose diária em mg
- usageDuration: tempo de uso em meses
- sensitivity: "normal" ou "high"
- comorbidities: array de comorbidades
- expectedPlan: descrição do plano de desmame
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  interacoes: `Gere um caso clínico COMPLETO para o Simulador de Interações Medicamentosas.
O caso deve conter:
- patient: { name, age, sex, diagnosis, clinicalContext }
- scenario: descrição do cenário
- drugs: array de strings (nomes em INGLÊS, 3-6 medicamentos)
- comorbidities: array de strings ("renal", "hepatic", "cardiac", "elderly")
- expectedInteractions: array de { drugA, drugB, severity ("high"|"medium"|"low"), mechanism, conduct }
- clinicalTip: dica farmacológica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  // ===================== FISIOLOGIA =====================
  sna: `Gere um caso para o Simulador do Sistema Nervoso Autônomo.
O JSON deve conter EXATAMENTE estes campos (sem campos extras):
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica detalhada
- initialSympathetic: número 0-100 (tônus simpático inicial, ex: 40)
- initialParasympathetic: número 0-100 (tônus parassimpático inicial, ex: 50)
- expectedFC: [min, max] frequência cardíaca esperada (ex: [60, 80])
- expectedPAS: [min, max] pressão arterial sistólica esperada (ex: [110, 130])
- clinicalTip: dica clínica educativa
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "eletrofisiologia-cardiaca": `Gere um caso para o Simulador de Eletrofisiologia Cardíaca.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialNa: número 0-100 (atividade canal Na+, ex: 100)
- initialK: número 0-100 (atividade canal K+, ex: 100)
- initialCa: número 0-100 (atividade canal Ca2+, ex: 100)
- cellType: "ventricular" | "nodal" | "atrial" | "purkinje"
- expectedPhase: fase do potencial de ação mais afetada (ex: "fase 0")
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "depuracao-renal": `Gere um caso para o Simulador de Depuração Renal.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialAfferent: número 0-100 (tônus arteriolar aferente, ex: 70)
- initialEfferent: número 0-100 (tônus arteriolar eferente, ex: 60)
- initialHydration: número 0-100 (hidratação, ex: 80)
- initialPermeability: número 0-100 (permeabilidade tubular, ex: 100)
- expectedTFG: [min, max] taxa filtração glomerular esperada (ex: [60, 120])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "equilibrio-acido-base": `Gere um caso para o Simulador de Equilíbrio Ácido-Base.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialPH: número (pH arterial, ex: 7.4)
- initialPCO2: número (pCO2 em mmHg, ex: 40)
- initialHCO3: número (HCO3 em mEq/L, ex: 24)
- expectedClassification: classificação esperada (ex: "acidose metabólica")
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "regulacao-glicemica": `Gere um caso para o Simulador de Regulação Glicêmica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialCarbIntake: número 0-100 (ingestão de carboidratos, ex: 50)
- initialInsulinSensitivity: número 0-100 (sensibilidade à insulina, ex: 80)
- initialPancreaticFunction: número 0-100 (função pancreática, ex: 95)
- expectedGlycemia: [min, max] glicemia esperada (ex: [70, 140])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "eixo-hpa": `Gere um caso para o Simulador do Eixo HPA.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialStress: número 0-100 (nível de estresse, ex: 30)
- initialExogenousCortisol: número 0-100 (corticoide exógeno, ex: 0)
- expectedCortisol: [min, max] cortisol esperado (ex: [5, 25])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "cinetica-enzimatica": `Gere um caso para o Simulador de Cinética Enzimática.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialVmax: número (velocidade máxima, ex: 100)
- initialKm: número (Km em µM, ex: 50)
- expectedVmax: [min, max] Vmax esperado (ex: [90, 110])
- expectedKm: [min, max] Km esperado (ex: [45, 55])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "secrecao-gastrica": `Gere um caso para o Simulador de Secreção Gástrica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialHistamine: boolean (histamina ativa, ex: true)
- initialAcetylcholine: boolean (acetilcolina ativa, ex: true)
- initialGastrin: boolean (gastrina ativa, ex: true)
- initialBlockPPI: boolean (IBP ativo, ex: false)
- initialBlockH2: boolean (bloqueador H2 ativo, ex: false)
- initialBlockAnticholinergic: boolean (anticolinérgico ativo, ex: false)
- expectedPH: [min, max] pH gástrico esperado (ex: [4, 7])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "cascata-coagulacao": `Gere um caso para o Simulador da Cascata de Coagulação.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- disabledFactors: array de strings com fatores desativados (ex: ["VIII"] para hemofilia A, ["II","VII","IX","X"] para varfarina)
- expectedTP: [min, max] tempo de protrombina esperado em segundos (ex: [10, 14])
- expectedINR: [min, max] INR esperado (ex: [0.8, 1.2])
- expectedTTPa: [min, max] TTPa esperado em segundos (ex: [25, 35])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "compartimentos-adme": `Gere um caso para o Simulador de Compartimentos ADME.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialBioavailability: número 0-100 (biodisponibilidade %, ex: 85)
- initialVd: número 0-100 (volume de distribuição, ex: 50)
- initialClearance: número 0-100 (depuração, ex: 20)
- initialKa: número 0-100 (velocidade de absorção, ex: 70)
- initialFirstPass: boolean (efeito de primeira passagem ativo, ex: true)
- expectedCmax: [min, max] concentração máxima esperada (ex: [5, 30])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  // ===================== BIOQUÍMICA =====================
  "cadeia-eletrons": `Gere um caso para o Simulador da Cadeia de Transporte de Elétrons.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialNADH: número 0-100 (produção de NADH %, ex: 60)
- initialFADH2: número 0-100 (produção de FADH2 %, ex: 40)
- inhibitors: { rotenone: boolean, antimycinA: boolean, cyanide: boolean, dnp: boolean }
- expectedATP: [min, max] ATP produzido esperado (ex: [20, 38])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "dissociacao-hemoglobina": `Gere um caso para o Simulador de Dissociação da Hemoglobina.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialPH: número (pH sanguíneo, ex: 7.40)
- initialPCO2: número (pCO2 em mmHg, ex: 40)
- initialTemp: número (temperatura em °C, ex: 37)
- initialBPG: número (2,3-BPG em mM, ex: 5)
- expectedP50: [min, max] P50 esperado em mmHg (ex: [24, 28])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "glicolise-gliconeogenese": `Gere um caso para o Simulador de Glicólise vs Gliconeogênese.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialFed: boolean (estado alimentado, ex: true)
- initialInsulin: número 0-100 (insulina %, ex: 60)
- initialGlucagon: número 0-100 (glucagon %, ex: 30)
- expectedFlux: "glycolysis" | "gluconeogenesis" (fluxo metabólico esperado)
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "cinetica-avancada": `Gere um caso para o Simulador de Cinética Enzimática Avançada.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialVmax: número (Vmax, ex: 100)
- initialKm: número (Km, ex: 10)
- inhibitorType: "none" | "competitive" | "noncompetitive" | "uncompetitive"
- expectedKmApp: [min, max] Km aparente esperado (ex: [8, 12])
- expectedVmaxApp: [min, max] Vmax aparente esperado (ex: [90, 110])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "ciclo-ureia": `Gere um caso para o Simulador do Ciclo da Ureia.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- deficiencies: { cpsI: boolean, otc: boolean, ass: boolean, asl: boolean, arginase: boolean }
- expectedAmmonia: [min, max] amônia esperada em µmol/L (ex: [50, 200])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "acido-araquidonico": `Gere um caso para o Simulador da Cascata do Ácido Araquidônico.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialStimulus: número 0-100 (estímulo inflamatório, ex: 70)
- drugs: { aspirin: boolean, ibuprofen: boolean, celecoxib: boolean, corticosteroid: boolean, zileuton: boolean, montelukast: boolean }
- expectedPGE2: [min, max] PGE2 esperada (% do normal, ex: [10, 50])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  lipoproteinas: `Gere um caso para o Simulador de Metabolismo de Lipoproteínas.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialFatIntake: número 0-100 (ingestão de gordura, ex: 50)
- initialLPL: número 0-100 (atividade LPL, ex: 80)
- initialLDLReceptor: número 0-100 (atividade receptor LDL, ex: 80)
- drugs: { statin: boolean, resin: boolean, ezetimibe: boolean, pcsk9i: boolean, fibrate: boolean }
- expectedLDL: [min, max] LDL esperado (ex: [70, 130])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "pentoses-fosfato": `Gere um caso para o Simulador da Via das Pentoses Fosfato.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- g6pdDeficient: boolean (deficiência de G6PD, ex: false)
- oxidantAgent: string (agente oxidante, ex: "primaquina", "dapsona", "sulfonamida", "fava")
- oxidantDose: número 0-100 (dose do oxidante, ex: 50)
- expectedHemolysis: [min, max] hemólise esperada (% ex: [0, 50])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "titulacao-aminoacidos": `Gere um caso para o Simulador de Titulação de Aminoácidos.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição educativa
- aminoAcidIndex: número (índice do aminoácido na lista do simulador, 0-9)
- startpH: número (pH inicial da titulação, ex: 1.0)
- clinicalTip: dica clínica sobre o aminoácido
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "operon-lac": `Gere um caso para o Simulador do Operon Lac.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição educativa
- initialGlucose: número 0-100 (concentração de glicose, ex: 50)
- initialLactose: número 0-100 (concentração de lactose, ex: 50)
- expectedTranscription: [min, max] nível de transcrição esperado (% ex: [0, 100])
- clinicalTip: dica educativa
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  // ===================== FARMACOLOGIA BÁSICA =====================
  "dose-resposta": `Gere um caso para o Simulador de Curva Dose-Resposta.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, weight, diagnosis }
- scenario: descrição clínica
- initialEC50: número (EC50 inicial, ex: 50)
- initialEmax: número (Emax inicial %, ex: 100)
- expectedEC50: [min, max] EC50 esperado (ex: [40, 60])
- expectedEmax: [min, max] Emax esperado (ex: [90, 110])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "transducao-sinal": `Gere um caso para o Simulador de Transdução de Sinal.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- targetReceptor: string (tipo de receptor, ex: "gpcr-gs", "gpcr-gq", "rtk", "canal-ionico")
- expectedBlockStep: número (-1 se nenhum bloqueio, ou índice da etapa bloqueada)
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "janela-terapeutica-farma": `Gere um caso para o Simulador de Janela Terapêutica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- drugName: nome do fármaco (ex: "Lítio", "Digoxina", "Fenitoína")
- de50: número (DE50, ex: 30)
- dl50: número (DL50, ex: 65)
- expectedDose: [min, max] dose segura esperada (ex: [20, 40])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "vias-administracao": `Gere um caso para o Simulador de Vias de Administração.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- expectedRoute: string (via ótima, ex: "oral", "iv", "im", "sc", "sl")
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "bloqueio-neuromuscular": `Gere um caso para o Simulador de Bloqueio Neuromuscular.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- expectedAgent: string (tipo de agente, ex: "despolarizante", "nao-despolarizante")
- expectedReversal: string (agente reversor, ex: "nenhum", "neostigmina", "sugammadex")
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "farmaco-autonomica": `Gere um caso para o Simulador de Farmacologia Autonômica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- expectedDrug: string (fármaco esperado, ex: "atropina", "propranolol", "fenilefrina", "salbutamol")
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "tolerancia-dependencia": `Gere um caso para o Simulador de Tolerância e Dependência.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- drugClass: string (classe do fármaco, ex: "opioide", "benzodiazepínico", "álcool", "anfetamina")
- expectedWeeks: [min, max] semanas para tolerância (ex: [4, 12])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  farmacogenomica: `Gere um caso para o Simulador de Farmacogenômica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- drugType: "pro-farmaco" | "farmaco-ativo" (tipo de fármaco)
- enzyme: string (enzima CYP, ex: "CYP2D6", "CYP2C19", "CYP3A4")
- expectedPhenotype: "lento" | "intermediario" | "extensivo" | "ultra-rapido"
- expectedDoseAdjust: [min, max] ajuste de dose (% do normal, ex: [80, 120])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  // ===================== FARMACOTÉCNICA =====================
  estabilidade: `Gere um caso para o Simulador de Estabilidade de Fármacos.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário farmacotécnico
- initialConcentration: número (concentração inicial, ex: 100)
- initialTemp: número (temperatura em °C, ex: 25)
- initialOrder: "zero" | "first" | "second" (ordem da reação de degradação)
- expectedT90Range: [min, max] t90 esperado em meses (ex: [5, 15])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "liberacao-farmacos": `Gere um caso para o Simulador de Liberação de Fármacos.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialCoating: número 0-100 (espessura do revestimento, ex: 50)
- initialParticleSize: número 0-100 (tamanho de partícula, ex: 50)
- expectedT80Range: [min, max] tempo para 80% de liberação em horas (ex: [4, 12])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  diluicao: `Gere um caso para o Simulador de Diluição Farmacêutica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialC1: número (concentração inicial em mg/mL, ex: 1)
- initialV1: número (volume inicial em mL, ex: 1)
- expectedC2Range: [min, max] concentração final esperada (ex: [0.05, 0.15])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  reologia: `Gere um caso para o Simulador de Reologia Farmacêutica.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialBehavior: "newtonian" | "pseudoplastic" | "dilatant" | "bingham" (comportamento reológico)
- initialViscosity: número 0-100 (viscosidade, ex: 70)
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "hlb-emulsoes": `Gere um caso para o Simulador de HLB e Emulsões.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- expectedHLBRange: [min, max] HLB requerido (ex: [9, 12])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  granulometria: `Gere um caso para o Simulador de Granulometria.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialMean: número (diâmetro médio em µm, ex: 150)
- initialSpread: número 0-100 (dispersão granulométrica, ex: 30)
- expectedD50Range: [min, max] D50 esperado em µm (ex: [100, 200])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  compressao: `Gere um caso para o Simulador de Compressão de Comprimidos.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialForce: número 0-100 (força de compressão, ex: 50)
- initialGranuleSize: número 0-100 (tamanho do grânulo, ex: 50)
- initialLubricant: número 0-100 (concentração de lubrificante, ex: 20)
- expectedHardnessRange: [min, max] dureza esperada em kP (ex: [6, 10])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "tampao-farmaceutico": `Gere um caso para o Simulador de Tampão Farmacêutico.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialBuffer: string (nome do tampão, ex: "Fosfato", "Acetato", "Citrato")
- targetpH: número (pH alvo, ex: 7.0)
- expectedpHRange: [min, max] pH esperado (ex: [6.5, 7.5])
- clinicalTip: dica farmacotécnica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  // ===================== QUÍMICA FARMACÊUTICA =====================
  "sar-explorer": `Gere um caso para o Simulador de Relação Estrutura-Atividade (SAR).
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, scaffold, drugClass } (scaffold deve ser "benzodiazepine", "sulfonamide" ou "fluoroquinolone")
- scenario: descrição do projeto SAR
- initialHalogen: número 0-100 (substituinte halogênio %, ex: 50)
- initialOH: número 0-100 (substituinte hidroxila %, ex: 20)
- initialCH3: número 0-100 (substituinte metila %, ex: 30)
- initialCF3: número 0-100 (substituinte trifluorometila %, ex: 10)
- expectedPotencyRange: [min, max] potência esperada (ex: [60, 90])
- clinicalTip: dica sobre a relação estrutura-atividade
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  lipinski: `Gere um caso para o Simulador de Regra de Lipinski.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário de design de fármacos
- initialMW: número (peso molecular, ex: 350)
- initialLogP: número (LogP, ex: 2.5)
- initialHBD: número (doadores de ligação H, ex: 2)
- initialHBA: número (aceitadores de ligação H, ex: 5)
- expectedViolations: número (violações Lipinski esperadas, ex: 0)
- clinicalTip: dica sobre druglikeness
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  bioisosterismo: `Gere um caso para o Simulador de Bioisosterismo.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário
- initialGroup: string (grupo funcional original, ex: "cooh", "ester", "amide", "oh", "halogen")
- initialBioisostere: string (bioisóstero sugerido, ex: "tetrazole", "oxadiazole", "sulfonamide", "hydroxamic")
- bestBioisostere: string (melhor bioisóstero para o caso)
- clinicalTip: dica sobre bioisosterismo
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "metabolismo-farmacos": `Gere um caso para o Simulador de Metabolismo de Fármacos.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialProdrug: string (pró-fármaco, ex: "enalapril", "clopidogrel", "codeina", "valaciclovir")
- initialCypActivity: número 0-200 (atividade CYP %, ex: 100)
- expectedActiveRange: [min, max] nível do metabólito ativo esperado (ex: [30, 70])
- clinicalTip: dica clínica
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "docking-simplificado": `Gere um caso para o Simulador de Docking Simplificado.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário de docking
- initialTarget: string (alvo molecular, ex: "cox2", "ace", "hmgcoa", "opioide")
- initialDistance: número (distância ligando-sítio em Å, ex: 3.5)
- expectedDeltaGRange: [min, max] energia de ligação esperada em kcal/mol (ex: [-12, -8])
- clinicalTip: dica sobre docking molecular
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  quiralidade: `Gere um caso para o Simulador de Quiralidade.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialDrug: string (fármaco quiral, ex: "omeprazol", "ibuprofeno", "cetirizina", "talidomida")
- initialEnantiomericExcess: número 0-100 (excesso enantiomérico %, ex: 100)
- expectedAnswer: "eutomer" | "distomer" | "racemato" (resposta esperada)
- clinicalTip: dica sobre quiralidade
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "pka-absorcao": `Gere um caso para o Simulador de pKa e Absorção.
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição clínica
- initialPka: número (pKa do fármaco, ex: 3.5)
- initialType: "weak_acid" | "weak_base" (tipo do fármaco)
- initialPH: número (pH do compartimento, ex: 1.5)
- expectedAbsorptionSite: string (local de absorção esperado, ex: "estomago", "intestino")
- clinicalTip: dica sobre ionização e absorção
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  "qsar-simplificado": `Gere um caso para o Simulador de QSAR (Hansch).
O JSON deve conter EXATAMENTE estes campos:
- patient: { name, age, sex, clinicalContext }
- scenario: descrição do cenário QSAR
- initialSeries: string (série congênere, ex: "sulfonamides", "barbiturates", "phenols", "benzoics")
- initialLogP: número (LogP inicial, ex: 1.0)
- initialSigma: número (constante de Hammett σ, ex: 0)
- expectedOptimalLogPRange: [min, max] LogP ótimo (ex: [0.7, 1.2])
- clinicalTip: dica sobre QSAR
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo`,

  // ===================== CLÍNICOS ESPECIALIZADOS =====================
  "metodo-soap": `Gere um caso clínico COMPLETO para o Simulador do Método SOAP (prontuário farmacêutico).
O caso deve conter:
- scenario: breve descrição do cenário clínico (1-2 frases)
- patient: { name, age, weight, height, sex, diseases (array), allergies (array), vitalSigns: { bp, hr, temp, spo2 } }
- prescription: array de { drug, dose, route, frequency }
- labs: objeto com exames laboratoriais relevantes (ex: { creatinina: "1.2 mg/dL", glicemia: "180 mg/dL" })
- mainComplaint: queixa principal do paciente
- expectedSOAP: {
    subjetivo: array de strings (palavras-chave esperadas na seção Subjetivo, ex: ["queixa de dor", "há 3 dias", "uso crônico de AINE"]),
    objetivo: array de strings (palavras-chave esperadas na seção Objetivo, ex: ["PA 150/90", "creatinina 1.2", "glicemia 180"]),
    avaliacao: array de strings (palavras-chave esperadas na seção Avaliação, ex: ["PRM de segurança", "nefrotoxicidade por AINE", "HAS não controlada"]),
    plano: array de strings (palavras-chave esperadas na seção Plano, ex: ["suspender AINE", "monitorar função renal", "orientar paciente"])
  }
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Inclua pelo menos 2 PRMs identificáveis. Use cenários realistas de farmácia clínica.`,

  "paciente-ia-voz": `Gere uma persona de paciente para o Simulador de Paciente-IA por Voz (treino de anamnese e comunicação clínica).
O caso deve conter:
- title: título descritivo do caso (ex: "Dor abdominal com histórico minimizado")
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: objeto único contendo TODOS os campos abaixo (não crie campos irmãos fora de "patient"):
  - name, age (number), sex ("Masculino"|"Feminino"), occupation
  - diagnosis: resumo curtíssimo da queixa (ex: "Dor de garganta há 2 dias") — usado só para exibir o card do caso, nunca falado literalmente pelo paciente
  - chiefComplaint: igual a "diagnosis", repetido aqui (mesmo valor) para uso interno
  - spontaneousInfo: array de 2-4 strings — frases que o paciente conta espontaneamente assim que perguntado "o que trouxe você aqui?"
  - hiddenInfo: array de 2-4 objetos { fact, revealTrigger } — fatos clínicos relevantes que o paciente só revela se perguntado direta e especificamente; revealTrigger descreve textualmente que tipo de pergunta libera o fato (ex: "perguntado sobre uso de álcool ou hábitos de consumo")
  - personality: { traits (string), speechStyle (string), mood (string) }
  - redFlags: array de 1-3 strings — sinais de alarme que só aparecem se o aluno perguntar sobre eles especificamente
  - rubricFocus: array de 3-5 strings — competências de entrevista que este caso testa (ex: "perguntar sobre uso de substâncias", "investigar irradiação da dor", "abrir com pergunta aberta")

Varie entre queixas comuns de atenção primária (dor, sintomas gastrointestinais, respiratórios, emocionais). Pelo menos um "hiddenInfo" deve exigir uma pergunta específica e não genérica para ser revelado — o objetivo é testar se o aluno aprofunda a entrevista, não apenas segue um roteiro superficial. NUNCA inclua diagnóstico ou conduta terapêutica no caso — o exercício é sobre condução da entrevista, não sobre decisão clínica.`,

  mai: `Gere um caso clínico COMPLETO para o Simulador MAI (Medication Appropriateness Index).
O caso deve conter:
- scenario: breve descrição do cenário clínico (1-2 frases)
- patient: { name, age, weight, sex, diseases (array), allergies (array) }
- medications: array de objetos, cada um com:
  - drug: nome do medicamento
  - dose: dose prescrita
  - route: via de administração
  - frequency: frequência
  - indication: indicação clínica
  - expectedMAI: objeto com os 10 critérios do MAI, cada um com:
    - score: "A" (Apropriado) | "B" (Marginalmente apropriado) | "C" (Inapropriado)
    - justification: justificativa clínica
  Os 10 critérios são: indication, effectiveness, dose, directions, practicality, drugInteractions, diseaseInteractions, duplication, duration, costBenefit
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Inclua 3-5 medicamentos. Pelo menos 1 deve ter problemas significativos (scores "C"). Use polifarmácia realista em idosos.`,

  "cascata-prescricao": `Gere um caso clínico COMPLETO para o Simulador de Cascata de Prescrição.
O caso deve conter:
- scenario: breve descrição do cenário clínico (1-2 frases)
- patient: { name, age, sex, diseases (array), allergies (array) }
- medications: array CRONOLÓGICO de objetos, cada um com:
  - drug: nome do medicamento
  - dose: dose
  - startDate: data de início (formato "DD/MM/AAAA")
  - indication: motivo da prescrição
  - isCascade: boolean (true se é cascata de prescrição)
  - causedBy: string | null (nome do medicamento causador, se isCascade=true)
  - adverseEffect: string | null (efeito adverso que motivou a prescrição, se isCascade=true)
- difficulty: "Fácil"|"Médio"|"Difícil"
- title: título descritivo

Crie cadeias realistas de 5-8 medicamentos. Pelo menos 2 devem ser cascatas identificáveis. Exemplo: AINE→edema→furosemida→hipocalemia→KCl. Varie entre idosos polimedicados.`,

  // ===================== ODONTOLOGIA =====================
  odontograma: `Gere um caso clínico para o Simulador de Odontograma Interativo. O caso deve conter: title, difficulty, patient (name, age, sex), teeth (array de {number, findings: array de {type, icdas, description}}), idealTreatments (array de {tooth, treatment, justification}). Inclua 3-6 dentes com achados variados (cáries ICDAS 1-6, restaurações infiltradas, lesões endodônticas). Varie entre pacientes pediátricos e adultos.`,

  "anatomia-endodontia": `Gere um caso clínico para o Simulador de Anatomia Dental (Endodontia). O caso deve conter: title, difficulty, patient (name, age), tooth (number, type, canals: array de {name, curvature, length}), diagnosis (pulpite reversível/irreversível/necrose), idealTherapy (pulpotomia/pulpectomia/necropulpectomia), prognosis, clinicalConsequences. Varie entre dentes anteriores e posteriores com anatomias complexas.`,

  periodontograma: `Gere um caso clínico para o Simulador de Periodontograma. O caso deve conter: title, difficulty, patient (name, age, smoker: boolean, diabetic: boolean), depths (array de 6 números para sítios MV,V,DV,ML,L,DL), bop (array de 6 booleans), boneLoss (percentual), idealStage (I-IV), idealGrade (A-C), idealTreatments (array: rasp, antibio, cirurgia, regeneracao), consequence ({correct, wrong}). Use classificação AAP/EFP 2018.`,

  "anestesiologia-odonto": `Gere um caso clínico para o Simulador de Anestesiologia Odontológica. O caso deve conter: title, difficulty, patient (name, age, weight, comorbidities), procedure (description, region, nerve), idealTechnique, idealAnesthetic, maxDoseMgKg, complication ({title, desc, correctConduct}). Varie entre bloqueios e infiltrativas, pacientes cardiopatas e saudáveis.`,

  cefalometria: `Gere um caso clínico para o Simulador de Cefalometria. O caso deve conter: title, difficulty, patient (name, age, sex), classe (I/II/III), profile, sna, snb, anb, points ({S,N,A,B,Gn,Go} com x,y), idealClassification, idealTreatment (fixo/alinhadores/ortognatica/expansor), consequence ({correct, wrong}). Varie ANB entre -6 e +10.`,

  "radiografia-odonto": `Gere um caso clínico para o Simulador de Radiografia Odontológica. O caso deve conter: title, difficulty, exam (periapical/panoramica/interproximal), structures (array de nomes), pathologies (array de {name, type: radiolúcida/radiopaca/mista, classification, distractors: array}), idealDiagnosis, consequence ({correct, wrong}). Inclua diagnósticos diferenciais realistas.`,

  "farmacologia-odonto": `Gere um caso clínico para o Simulador de Farmacologia Odontológica. O caso deve conter: title, difficulty, patient (name, age, weight, profile, comorbidities, contraindications), procedure, idealAnalgesic, idealAINE, idealAntibiotic, risks ({renal, hepatic, cardiovascular, gastric}), scenario72h (texto descritivo do cenário adverso se prescrição inadequada). Varie entre nefropatas, cardiopatas, gestantes.`,

  "cirurgia-exodontia": `Gere um caso clínico para o Simulador de Cirurgia e Exodontia. O caso deve conter: title, difficulty, position (Mesioangular/Vertical/Horizontal/Distoangular), winter, pellGregory ({class: I-III, pos: A-C}), needsOsteotomy, needsOdontosection, complication ({title, desc, options: array de {label, correct}}), idealPreOp, idealPostOp (arrays de medicamentos), consequence ({correct, wrong}).`,

  // ===================== FISIOTERAPIA =====================
  goniometria: `Gere um caso clínico para o Simulador de Goniometria Articular. O caso deve conter: title, difficulty, patient (name, age, diagnosis), joint, movements (array de {name, measured, normal, deficit}), idealClassifications (array de {movement, classification: leve/moderado/grave}), idealTechniques (array), consequence ({correct, wrong}). Varie entre ombro, joelho, tornozelo, quadril.`,

  "avaliacao-postural": `Gere um caso clínico para o Simulador de Avaliação Postural. O caso deve conter: title, difficulty, patient (name, age, complaint), correctLandmarks (array de 8 pontos), distractorLandmarks (array de 4 pontos), deviations (array de {name, description}), primaryDeviation, diagnosisOptions (array com 1 correta + 3 distratores), idealProgram (array de exercícios), consequence ({correct, wrong}).`,

  "forca-muscular": `Gere um caso clínico para o Simulador de Força Muscular Oxford/MRC. O caso deve conter: title, difficulty, patient (name, age, diagnosis), muscles (array de {name, grade: 0-5, nerve}), pattern (hemiparesia/tetraparesia/radicular/miopatia), lesionLevel, idealProgram (array de exercícios), consequence ({correct, wrong}). Varie entre AVE, lesão medular, neuropatia.`,

  dermatomos: `Gere um caso clínico para o Simulador de Dermátomos. O caso deve conter: title, difficulty, patient (name, age, complaint), dermatomes (array de {level, sensitivity: normal/diminuída/ausente/aumentada}), lesionLevel, pattern (central/periférico), asiaClassification (A-E ou null), diagnosisOptions (array com 1 correta + distratores), consequence ({correct, wrong}).`,

  respiratorio: `Gere um caso clínico para o Simulador de Fisioterapia Respiratória. O caso deve conter: title, difficulty, patient (name, age, diagnosis, gasometry: {pH, pCO2, pO2, HCO3, SaO2}), auscultation (array de {region, sound}), idealTechniques (array), reevaluation ({improved: boolean, newFindings}), idealNextConduct (manter/trocar/vni/intubacao), consequence ({correct, wrong}).`,

  eletroterapia: `Gere um caso clínico para o Simulador de Eletroterapia. O caso deve conter: title, difficulty, patient (name, age, diagnosis, indication), idealModality, idealParameters ({frequency, intensity, time, modulation}), idealElectrodePlacement, contraindications (array), consequence ({correct, wrong}). Varie entre TENS, FES, corrente russa, interferencial.`,

  "testes-ortopedicos": `Gere um caso clínico para o Simulador de Testes Ortopédicos. O caso deve conter: title, difficulty, patient (name, age, complaint, mechanism), availableTests (array de {name, result: positivo/negativo, interpretation}), correctDiagnosis, diagnosisOptions (array com 1 correta + 3-4 distratores), idealRehab (array), consequence ({correct, wrong}). Varie entre ombro, joelho, tornozelo, coluna.`,

  berg: `Gere um caso clínico para o Simulador de Escala de Berg. O caso deve conter: title, difficulty, patient (name, age, diagnosis, history), items (array de 14 objetos com {task, score: 0-4}), totalScore, riskLevel (alto/moderado/baixo), idealProgram (array de exercícios de prevenção de quedas), consequence ({correct, wrong}). Varie entre Parkinson, pós-AVE, fragilidade.`,

  // ===================== NUTRIÇÃO =====================
  "avaliacao-nutricional": `Gere um caso clínico para o Simulador de Avaliação Nutricional Antropométrica. O caso deve conter: title, difficulty, patient (name, age, sex, weight, height, waist, hip, triceps, subscapular, suprailiac), idealBMIClass (desnutricao-grave/desnutricao-moderada/desnutricao-leve/eutrofico/sobrepeso/obesidade-i/obesidade-ii/obesidade-iii), idealRiskIndicators (array de: waist/whRatio/triceps/bodyFat), idealGoal (perda-intensa/perda-moderada/manutencao/ganho-moderado/ganho-rapido), consequence ({correct, wrong}). Varie entre idosos, obesos, desnutridos, adolescentes.`,

  "triagem-nutricional": `Gere um caso clínico para o Simulador de Triagem Nutricional NRS-2002. O caso deve conter: title, difficulty, patient (name, age, admission), nrsIdeal ({nutritional: 0-3, severity: 0-3, ageBonus: 0-1}), idealRiskClass (sem-risco/em-risco/alto-risco), idealConduct (monitorar/plano-nutricional/tn-precoce), idealRoute (oral/sng/sne/snj/npt), consequence ({correct, wrong}). Varie entre cirúrgico, oncológico, geriátrico, UTI.`,

  "necessidades-energeticas": `Gere um caso clínico para o Simulador de Necessidades Energéticas. O caso deve conter: title, difficulty, patient (name, age, sex, weight, height, condition), idealEquation (harris-benedict/mifflin), idealGET (número em kcal), getOptions (array de 4 números), idealPTN (%), idealCHO (%), idealLIP (%), idealDiet (hipercalorica/hiperproteica/hipossodica/padrao), consequence ({correct, wrong}). Varie entre queimadura, sepse, pós-operatório, politrauma.`,

  tne: `Gere um caso clínico para o Simulador de TNE. O caso deve conter: title, difficulty, patient (name, age, scenario), idealFormula (polimerica/oligomerica/elementar/especializada), idealVia (sng/sne/snj/gastrostomia), idealProtocol (progressao-rapida/progressao-padrao/progressao-lenta/bolus), complication (texto), idealComplicationAction (procinético/reduzir-velocidade/suspender/repor-fosforo/trocar-sonda), consequence ({correct, wrong}).`,

  tnp: `Gere um caso clínico para o Simulador de TNP. O caso deve conter: title, difficulty, patient (name, age, scenario), idealGlucose (%), idealAA (%), idealLipid (%), idealAccess (periferico/central), idealCompatDrugs (array), labAlteration (texto), idealLabAction (reduzir-glicose/suspender-lipideos/repor-fosforo/manter), consequence ({correct, wrong}).`,

  disfagia: `Gere um caso clínico para o Simulador de Disfagia. O caso deve conter: title, difficulty, patient (name, age, scenario), idealTests (array de agua/ausculta/oximetria), testResults ({agua, ausculta, oximetria}), idealFOIS (1-7), idealConsistency (liquido-fino/nectar/mel/pudim/macio), idealStrategies (array de queixo/supraglotica/espessamento), idealExam (videofluoroscopia/nasofibro/nenhum), consequence ({correct, wrong}).`,

  "nutricao-renal": `Gere um caso clínico para o Simulador de Nutrição Renal. O caso deve conter: title, difficulty, patient (name, age, scenario, labs: {ureia, creatinina, K, P, Ca, albumina}), idealProtein (0.6-0.8/0.8-1.0/1.0-1.2/1.2-1.5), idealK/idealP/idealNa/idealLiquido (sem-restricao/moderado/restrito/muito-restrito), idealFoodIssues (array), idealSupplements (array), consequence ({correct, wrong}).`,

  "nutricao-materno-infantil": `Gere um caso clínico para o Simulador de Nutrição Materno-Infantil. O caso deve conter: title, difficulty, patient (name, age, ig, imcPreGest, currentWeight, preWeight, height, labs), idealAtalah (baixo-peso/adequado/sobrepeso/obesidade), idealGainRange, idealSupplements ({acidoFolico, ferro, calcio, vitD, omega3}), complication (texto), idealCompAction (aumentar-ferro/dieta-dmg/restringir-sodio/manter), consequence ({correct, wrong}).`,

  "farmacoterapia-hepatopatia": `Gere um caso clínico COMPLETO para o Simulador de Hepatopatias e Ajuste Terapêutico.
O simulador mostra o hepatograma após 7 dias de uma conduta escolhida pelo aluno (fármaco + dose, ou uma conduta como "Suspender o fármaco suspeito"), o escore de Child-Pugh e riscos de efeitos adversos. O caso é usado em atividades em grupo com "Modo Desafio": o aluno testa condutas, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array; use apenas: "Cirrose", "Ascite", "Etilista", "DM2", "Idoso", "DRC"), diagnosis (hipótese diagnóstica curta, uso do professor) }
- scenario: apresentação clínica em 2-4 frases e, ao final, "Os exames revelam os seguintes resultados: ..." com os MESMOS valores de baseLab (bilirrubina total, albumina, INR, ALT, AST e o que for relevante). NUNCA escreva o diagnóstico, a causa provável nem a conduta no scenario: apenas achados e valores (por exemplo, inclua "sem ascite ao exame" quando for o caso).
- baseLab: { alt, ast, fa, ggt (U/L), bilirrubinaD, bilirrubinaI, bilirrubinaT (mg/dL, bilirrubinaT = D + I), albumina (g/dL), tp (% de atividade), inr, nh3 (µmol/L; OPCIONAL, só se houver encefalopatia), cpk (U/L; OPCIONAL, só no arquétipo de interação estatina + azólico) }
  Limites superiores do painel: ALT 56, AST 40, FA 129, GGT 61, bilirrubina total 1,2, albumina mínima 3,5, INR 1,2, amônia 35, CPK 200.
- clinical: { encefalopatia (1 = ausente, 2 = grau I-II, 3 = grau III-IV), ascite (1 = ausente, 2 = leve, 3 = moderada/grave) } coerente com o scenario (é o estado inicial do Child-Pugh no simulador).
- expectedDrugs: 1 a 2 nomes EXATOS da lista do simulador: "N-Acetilcisteína (NAC)", "Paracetamol", "Atorvastatina", "Isoniazida", "Fluconazol", "Lactulose", "Rifaximina", "Vitamina K", "Albumina 20%", "Suspender o fármaco suspeito". Não invente outros nomes.
- flags: ["estatina-azolico"] SOMENTE no arquétipo de interação estatina + azólico (e então inclua também baseLab.cpk); caso contrário omita.
- clinicalTip: 1-2 frases com a conduta e limites de segurança.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- NAC reduz ALT/AST/INR apenas em lesão aguda maciça (ALT ou AST > 1000, intoxicação por paracetamol).
- Vitamina K reduz o INR, exceto em necrose maciça (ALT/AST > 1000); ela não muda ALT, bilirrubina nem amônia.
- Paracetamol: até 2 g/dia é neutro na cirrose; em lesão hepatocelular ativa (ALT > 500) piora os exames em qualquer dose.
- "Suspender o fármaco suspeito" só age em lesão hepatocelular por fármaco de uso contínuo (ALT entre 150 e 1000); é inerte na cirrose e na ingestão aguda única.
- Lactulose e rifaximina reduzem a amônia (só existe se baseLab.nh3 estiver definido); a lactulose custa mais efeito GI que a rifaximina.
- Albumina 20% só eleva a albumina sérica. Isoniazida, fluconazol e atorvastatina elevam enzimas.

ARQUÉTIPOS (varie entre eles): (1) intoxicação aguda por paracetamol; (2) hepatite medicamentosa por fármaco de uso contínuo (ex.: isoniazida) em paciente com fator de risco; (3) cirrose descompensada com encefalopatia e/ou ascite (ALT/AST baixas, bilirrubina, INR e albumina alterados); (4) miopatia/interação estatina + azólico (transaminases altas com CPK muito alta e função hepática normal); (5) encefalopatia hepática precipitada por infecção ou constipação.

COERÊNCIA OBRIGATÓRIA: valores plausíveis para o arquétipo (ALT > 1000 só em lesão aguda; cirrose avançada tem ALT baixa); o scenario, baseLab, clinical e expectedDrugs precisam concordar entre si; o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora.`,

  "farmacoterapia-renal": `Gere um caso clínico COMPLETO para o Simulador de Função Renal e Ajuste de Dose (Farmacoterapia Laboratorial).
O simulador calcula o ClCr por Cockcroft-Gault, mostra a "Faixa de dose para este ClCr" do fármaco escolhido (e a AUC24 estimada da vancomicina) e projeta 7 dias de creatinina, ureia, K⁺ e Na⁺. O caso é usado em atividades em grupo com "Modo Desafio": o aluno testa fármacos e doses, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array; use apenas: "DRC G3a", "DRC G3b", "DRC G4", "DM2", "HAS", "ICC", "FA", "Idoso"), diagnosis (hipótese curta, uso do professor) }
- scenario: apresentação em 2-4 frases com idade, peso, comorbidades, medicamentos em uso (com dose) e os valores de creatinina e K⁺ IGUAIS aos de baseLab. NUNCA escreva o diagnóstico, a causa provável nem a conduta: apenas achados e valores. A creatinina deve estar ESTÁVEL (diga isso) quando o ajuste for por ClCr; só descreva lesão aguda se o arquétipo for esse.
- baseLab: { creatinina (mg/dL), ureia (mg/dL), k (mEq/L), na (mEq/L), ca (mg/dL), fosforo (mg/dL), hb (g/dL) }. O ClCr do paciente é (140 - idade) × peso ÷ (72 × creatinina), × 0,85 se mulher: escolha idade, peso e creatinina para cair no estágio desejado (G3a 45-59; G3b 30-44; G4 15-29).
- expectedDrugs: 1 a 2 nomes EXATOS da lista do simulador: "Vancomicina", "Gentamicina", "Metformina", "Digoxina", "Ibuprofeno", "Alopurinol", "Gabapentina", "Lítio", "Linagliptina", "Suspender o fármaco suspeito". Não invente outros.
- flags: ["suspensao"] SOMENTE se o caso tiver um fármaco suspeito de causar a piora (lesão aguda ou toxicidade), para liberar "Suspender o fármaco suspeito"; caso contrário omita.
- recuperacao (OPCIONAL, só com flags ["suspensao"]): { lag (dias até o pico da creatinina após suspender; 0 a 3), picoCr (aumento em mg/dL durante o lag; 0 a 0,3), crDia7 (creatinina no 7º dia; menor que baseLab.creatinina), kDia7 (K⁺ no 7º dia; opcional), nota (1-2 frases dizendo o que a conduta inclui e que a trajetória é didática) }
- digoxinemia (OPCIONAL, só no arquétipo de toxicidade digitálica): { doseAtual (mg/dia, ex.: 0.25), nivel (ng/mL medido nessa dose), tMeiaDias (3.5) }
- clinicalTip: 1-2 frases com a conduta e limites de segurança.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Vancomicina: dose em mg a cada 12 h; AUC24 estimada = dose diária ÷ (0,689 × ClCr + 3,66) × 0,06 L/h; alvo 400-600; o teto da faixa mantém a AUC ≤ 600. A creatinina quase não diferencia as doses.
- Metformina: teto de 1000 mg/dia com ClCr 30-44; selo de contraindicação abaixo de 30; não altera creatinina nem K⁺. Linagliptina: dose fixa, dispensa ajuste renal.
- Gentamicina e ibuprofeno: elevam creatinina (mais intensamente com ClCr < 30); ibuprofeno também eleva K⁺ e tem selo de contraindicação abaixo de 30. A digoxina não altera creatinina nem K⁺; o simulador projeta a digoxinemia no equilíbrio proporcional à dose.
- O simulador NÃO modela glicemia, lactato, magnésio, ECG nem eficácia antimicrobiana: não construa a pergunta em torno deles.

ARQUÉTIPOS (varie entre eles): (1) vancomicina em DRC G3 (ajuste por AUC); (2) metformina em DRC G4 com alternativa sem ajuste renal; (3) aminoglicosídeo com creatinina em ascensão (suspender); (4) AINE em idoso com IRA pré-renal ("triplo whammy"); (5) toxicidade digitálica em DRC com hipocalemia por diurético.

COERÊNCIA OBRIGATÓRIA: scenario, baseLab, expectedDrugs, flags, recuperacao e digoxinemia precisam concordar entre si; o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora.`,

  "farmacoterapia-acido-base": `Gere um caso clínico COMPLETO para o Simulador de Distúrbios Ácido-Base e Eletrólitos (Farmacoterapia Laboratorial).
O simulador mostra a gasometria e os eletrólitos basais, deixa o aluno escolher até 5 fármacos e doses, e projeta 24 h de pH, HCO3-, pCO2, Na+, K+, Ca2+, Mg2+, Cl-, lactato, o ânion gap (AG) e barras de risco de efeitos adversos. O caso é usado em atividades em grupo com "Modo Desafio": o aluno testa fármacos e doses, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array curto de comorbidades, ex.: "DM1", "DRC G4", "HAS", "Insuficiência Cardíaca Congestiva", "Pós-op neuro") }
- scenario: apresentação em 2-4 frases com idade, comorbidades, medicamentos em uso (com dose), sintomas e os valores de gasometria e eletrólitos IGUAIS aos de baseLab. NUNCA escreva o diagnóstico, a causa provável nem a conduta: apenas achados e valores (inclua osmolaridades, Na+ urinário e exame de volemia quando o caso for de sódio).
- baseLab: { pH, pCO2 (mmHg), pO2 (mmHg), hco3 (mEq/L), be, lactato (mmol/L), na (mEq/L), k (mEq/L), ca (mg/dL), mg (mg/dL), cl (mEq/L), glicemia (mg/dL) }. Os números precisam ser fisiologicamente coerentes (Henderson-Hasselbalch; o AG = na - (cl + hco3) deve bater com o tipo de acidose).
- expectedDrugs: 1 a 3 nomes EXATOS da lista do simulador: "NaHCO3 8.4%", "KCl 19.1%", "NaCl 0.9%", "NaCl 3% (hipertônico)", "Gluconato de Cálcio 10%", "MgSO4 50%", "Furosemida", "Insulina Regular + Glicose", "Poliestirenossulfonato (Sorcal)", "Digoxina", "Espironolactona". Não invente outros.
- clinicalTip: 1-2 frases com a conduta e os limites de segurança (por exemplo, velocidade de correção do Na+).
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Insulina Regular + Glicose: desloca o K+ para dentro da célula (queda de 0,6 a 1,0 mEq/L) em qualquer caso; só recupera pH e HCO3- quando o AG basal for maior que 16 (cetoacidose). Em acidose hiperclorêmica (AG normal) ela NÃO corrige o HCO3-.
- NaHCO3 8.4%: sobe HCO3- e pH, derruba pouco o K+ (0,2 a 0,3), aumenta Na+ e as barras de sobrecarga volêmica e hipernatremia.
- NaCl 3% (hipertônico): o Na+ sobe por Adrogué-Madias com o peso e a idade do paciente (água corporal total = peso × 0,6 homem adulto, 0,5 mulher adulta ou homem idoso, 0,45 mulher idosa): variação por litro = (513 - Na) / (ACT + 1), proporcional ao volume (cerca de 1,5 mEq/L por 100 mL numa mulher idosa de 55 kg). O Cl- sobe junto. O simulador NÃO modela a urina nem o ADH: o NaCl 0,9% aparece subindo um pouco o Na+ mesmo na SIADH; o aluno resolve a osmolaridade urinária pela conta.
- Gluconato de Cálcio 10%: sobe o Ca2+ e NÃO baixa o K+ (o efeito é na membrana do miocárdio, que o simulador não mostra).
- Poliestirenossulfonato (Sorcal): baixa o K+ devagar (início em ~2 h) e sobe discretamente o Na+. Espironolactona: sobe o K+; não modela o efeito sobre o pH.
- Furosemida: baixa Na+, K+, Cl-, Mg2+ e Ca2+ e sobe discretamente o HCO3-. KCl: sobe o K+ (efeito reduzido a 35% se o Mg2+ estiver abaixo de 1,5 mg/dL); MgSO4: sobe o Mg2+. Digoxina: não mexe em eletrólitos, mas a barra "Toxicidade Digitálica" cresce quanto menor o K+.
- O simulador NÃO modela ECG, fim do efeito da insulina (4-6 h), ADH, osmolaridade urinária, volemia nem glicemia: não construa a pergunta em torno disso como desfecho a observar.

ARQUÉTIPOS (varie entre eles): (1) cetoacidose diabética (AG alto; NaCl 0,9% + insulina); (2) alcalose metabólica hipoclorêmica por vômitos (NaCl 0,9% + KCl); (3) hipocalemia com digoxina e hipomagnesemia (KCl + MgSO4); (4) hipercalemia com acidose de AG normal em DRC com IECA + espironolactona (cálcio + insulina + remoção); (5) hiponatremia sintomática por SIADH (NaCl 3% em bolus; 0,9% piora).

COERÊNCIA OBRIGATÓRIA: scenario, baseLab (inclusive o AG), expectedDrugs e clinicalTip precisam concordar entre si; o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora.`,

  "farmacoterapia-infeccao-lab": `Gere um caso clínico COMPLETO para o Simulador de Sinais Laboratoriais de Infecção (Farmacoterapia Laboratorial).
O simulador projeta, para 48 h depois da conduta escolhida pelo aluno (fármaco + dose, ou "Sem antimicrobiano (observação)"), leucócitos, neutrófilos, PCR, PCT, lactato e temperatura, mostra a cobertura do fármaco para o provável agente e riscos de efeitos adversos. O caso é usado em atividades em grupo com "Modo Desafio": o aluno testa condutas, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array curto: comorbidades como "DM2", "DPOC", "Leucemia", "QT"), diagnosis (hipótese curta, uso do professor) }
- scenario: apresentação em 3-5 frases com idade, peso, comorbidades, sinais vitais relevantes, tempo de doença e os valores de baseLab (leucócitos com bastões, PCR, PCT, lactato, temperatura). NUNCA escreva o diagnóstico etiológico, o agente nem a conduta: apenas achados e valores. Termine dizendo que os marcadores da tela mostram o valor projetado para 48 h depois da conduta escolhida.
- baseLab: { leucocitos (/mm³), neutrofilos (/mm³, neutrófilos absolutos), linfocitos (/mm³), bastoes (/mm³), pcr (mg/L), pct (ng/mL), lactato (mmol/L), temp (°C), hemocultura (texto: "Pendente", "Colhida", "Não indicada" ou o resultado) }. neutrofilos + linfocitos + bastoes ≤ leucocitos.
- expectedDrugs: 1 a 2 nomes EXATOS da lista do simulador: "Amoxicilina", "Ceftriaxona", "Piperacilina-Tazobactam", "Vancomicina", "Meropenem", "Oseltamivir", "Sem antimicrobiano (observação)". Não invente outros.
- cobertura: { agentes (texto: agente(s) provável(is) contra os quais a cobertura é avaliada), adequada (array de nomes da lista), parcial (array opcional), amploDemais (array opcional, subconjunto de adequada: espectro maior que o necessário) }. O que não estiver em adequada nem em parcial é tratado como inadequado (sem efeito sobre os marcadores). expectedDrugs deve ser coerente com cobertura.adequada (ou "Sem antimicrobiano (observação)" em quadro viral).
- clinicalTip: 1-2 frases com a conduta e limites de segurança.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Com cobertura adequada, todos os antibacterianos produzem a mesma queda de PCR/PCT/leucócitos/temperatura (o espectro maior não derruba mais o PCR); a diferença entre eles está no card de cobertura (amploDemais) e nas barras de risco. Cobertura parcial reduz o efeito a 40%; inadequada (e antibiótico em quadro viral) não altera nada.
- Oseltamivir só age em quadro viral (cobertura.adequada = ["Oseltamivir"]). "Sem antimicrobiano" mantém os marcadores no valor do caso: o simulador NÃO modela evolução natural nem piora sem tratamento.
- Leucócitos abaixo de 4000 não se alteram com o tratamento (neutropenia: a recuperação medular não é modelada).
- O simulador não modela volume, vasopressor, duração de sintomas nem a cultura em tempo real: não construa a pergunta em torno deles como desfecho a observar.

ARQUÉTIPOS (varie entre eles): (1) pneumonia adquirida na comunidade (escolha do β-lactâmico dirigido); (2) sepse de foco urinário ou abdominal (lactato > 4, risco de resistência); (3) síndrome gripal / viral (PCR e PCT baixos, sem antibiótico); (4) neutropenia febril (cobertura antipseudomonas); (5) desescalonamento após cultura, com marcadores de "hoje" já em melhora.

COERÊNCIA OBRIGATÓRIA: scenario, baseLab, cobertura e expectedDrugs precisam concordar entre si; valores plausíveis para o arquétipo (PCT > 2 e PCR > 100 em bacteriana grave; PCT < 0,25 e PCR < 50 em viral); o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora.`,

  "farmacoterapia-dislipidemia": `Gere um caso clínico COMPLETO para o Simulador de Dislipidemia e Risco Cardiovascular (Farmacoterapia Laboratorial).
O simulador projeta, para 8 semanas depois do esquema montado pelo aluno (até 3 fármacos com dose), LDL, HDL, TG, CT, não-HDL (CT − HDL), Apo-B (acompanha o não-HDL) e CPK, com as metas do caso e barras de efeitos adversos. Os efeitos de fármacos diferentes se multiplicam. O caso é usado em atividades em grupo com "Modo Desafio": o aluno monta o esquema, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array curto: "DM2", "HAS", "IAM prévio", "Hipotireoidismo"...), diagnosis (descrição NEUTRA e curta do motivo da consulta, sem a conduta) }
- scenario: apresentação em 3-5 frases com idade, peso, comorbidades, esquema em uso (se houver) e TODOS os valores do baseLab (CT, LDL, HDL, TG, Apo-B e, se relevante, CPK). NUNCA escreva o diagnóstico, a conduta nem "precisa de X". Termine dizendo que a tela mostra o lipidograma projetado para 8 semanas depois do esquema escolhido.
- baseLab: { ct, ldl, hdl, tg (mg/dL), apoB (mg/dL), cpk (U/L, normal ~90-150) }. COERÊNCIA OBRIGATÓRIA: com TG ≤ 400, CT = LDL + HDL + TG/5 (Friedewald). Com TG > 400 informe o LDL DIRETO no ldl e diga isso no scenario.
- riskLevel: "intermediário"|"alto"|"muito alto" (muito alto = doença aterosclerótica; alto = DM2 longo com fatores, hipercolesterolemia familiar sem DCV, LDL ≥ 190, DRC), ldlTarget: 100 (intermediário) | 70 (alto) | 50 (muito alto).
- expectedDrugs: 1 a 3 nomes EXATOS da lista: "Atorvastatina", "Rosuvastatina", "Sinvastatina", "Ezetimiba", "Fenofibrato", "Evolocumabe", "Ômega-3".
- clinicalTip: 1-2 frases com a conduta e seus limites.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.
- OPCIONAIS (use só quando o arquétipo pedir):
  - background: array de { name, dose } com o esquema EM USO (nomes da lista; doses: Atorvastatina 10-80, Rosuvastatina 5-40, Sinvastatina 10-40, Ezetimiba 10, Fenofibrato 160, Evolocumabe 140, Ômega-3 1-4). Quando existe, o baseLab é o laboratório COM esse esquema (manter o esquema devolve exatamente o baseLab; trocar, somar ou retirar projeta a partir dele).
  - cpkOff: CPK depois de suspender o esquema em uso (mialgia por estatina: ~90-110).
  - tgTarget: meta de TG (500) quando o TG for o desfecho primário (TG > 500: risco de pancreatite). Nesse caso o ldl é direto e o riskLevel costuma ser "intermediário".
  - lifestyle: { label, effects: { tg: negativo, hdl: positivo, ldl: opcional } } para medidas não farmacológicas (abstinência alcoólica, dieta, perda de peso), com rótulo "(efeito estimado)".

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Estatinas seguem a regra dos 6%: dobrar a dose rende só ~6 pontos percentuais de LDL a mais (atorvastatina 10/20/40/80 = -37/-43/-49/-55%; rosuvastatina 5/10/20/40 = -38/-43/-48/-53%; sinvastatina 10/20/40 = -27/-32/-37%). Ezetimiba soma ~18% sobre o LDL que sobrou; evolocumabe ~60%; fenofibrato reduz TG ~45% e quase não mexe no LDL; ômega-3 reduz TG até ~30% em 4 g e proporcionalmente menos em doses menores.
- Mialgia/hepatotoxicidade/GI/rabdomiólise crescem com a dose e se combinam entre os fármacos; CPK sobe com fibrato + estatina e cai para o cpkOff ao suspender o esquema em uso.
- NÃO modela: PCSK9 em hipercolesterolemia familiar homozigótica, aférese, inclisirana, ácido bempedoico, interação farmacocinética (genfibrozila, CYP3A4), gestação, TSH, dados de seguimento além de 8 semanas.

ARQUÉTIPOS (varie entre eles): (1) prevenção primária de alto risco, naïve, com meta de LDL e não-HDL; (2) intolerância muscular a estatina (background com a estatina culpada, CPK alto, cpkOff); (3) hipertrigliceridemia grave (TG > 500, LDL direto, tgTarget, lifestyle); (4) prevenção secundária com estatina máxima em uso e LDL acima da meta (ezetimiba, depois iPCSK9); (5) hipercolesterolemia familiar com terapia dupla em uso (iPCSK9).

COERÊNCIA OBRIGATÓRIA: scenario, baseLab, riskLevel, ldlTarget, background e expectedDrugs precisam concordar entre si; o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora (ex.: o fibrato que melhora TG/HDL sem mexer no LDL; trocar de estatina de alta potência em dose máxima; retirar a ezetimiba).`,

  "farmacoterapia-glicemia": `Gere um caso clínico COMPLETO para o Simulador de Glicemia, Diabetes e Insulinoterapia (Farmacoterapia Laboratorial).
O simulador projeta, para o paciente já estabilizado após o esquema escolhido pelo aluno (um fármaco a adicionar + itens mantidos do esquema em uso), jejum, pós-prandial, HbA1c (projeção de ~3 meses), insulina, peptídeo-C, K⁺ e TFG, com barras de risco (hipoglicemia, GI, ganho de peso, cetoacidose, acidose láctica e, se houver IC, descompensação de IC). O caso é usado em atividades em grupo com "Modo Desafio": o aluno mexe no esquema, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array curto: "Obesa", "DRC G3b", "IC", "Idoso frágil", "DM1"...), diagnosis (descrição NEUTRA e curta do motivo da consulta, sem a conduta) }
- scenario: apresentação em 3-5 frases com idade, peso, comorbidades, esquema em uso (com doses) e TODOS os valores do baseLab (jejum, pós-prandial, HbA1c, insulina, peptídeo-C, creatinina, TFG, K⁺ e, na cetoacidose, pH, HCO₃⁻ e ânion gap) e a meta de HbA1c do caso. NUNCA escreva o diagnóstico, a conduta nem "precisa de X".
- baseLab: { jejum (mg/dL), pp (mg/dL), hba1c (%), insulina (µUI/mL), peptideoC (ng/mL), creatinina (mg/dL), tfg (mL/min), potassio (mEq/L) }. Opcionais, SÓ na cetoacidose: ph (ex.: 7.18), hco3 (ex.: 11), anionGap (ex.: 24). COERÊNCIA OBRIGATÓRIA: peptídeo-C baixo (< 0,6) só em DM1/deficiência de insulina; TFG coerente com a creatinina, a idade e o peso (Cockcroft-Gault).
- expectedDrugs: 1 a 3 nomes EXATOS da lista: "Metformina", "Glibenclamida", "Empagliflozina", "Sitagliptina", "Liraglutida", "Insulina NPH", "Insulina Glargina", "Insulina Lispro", "Pioglitazona".
- clinicalTip: 1-2 frases com a conduta e seus limites.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.
- OPCIONAIS (use só quando o arquétipo pedir):
  - regimen: array de { drug, dose } com o esquema EM USO. Nomes e doses válidas: Metformina 500-2550 (passo 250), Glibenclamida 2.5-20 (passo 2.5), Empagliflozina 10 ou 25, Sitagliptina 25/50/75/100, Liraglutida 0.6/1.2/1.8, Insulina NPH 10-60 (passo 2), Insulina Glargina 10-80 (passo 2), Insulina Lispro 4-30 (passo 2), Pioglitazona 15/30/45. Quando existe, o baseLab é o laboratório COM esse esquema (o aluno pode suspender itens e ajustar doses; o simulador desfaz o efeito de cada item suspenso).
  - ic: true quando o paciente tem insuficiência cardíaca (mostra a barra de descompensação de IC da pioglitazona).
  - hba1cTarget: meta de HbA1c do caso em % (ex.: 7.0, 7.5, 8.0, 8.5), escrita também no scenario.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Efeito pleno em 7 dias: metformina 2000 mg reduz ~1,4 ponto de HbA1c e ~40 mg/dL de jejum; sulfonilureia reduz ~1,4 ponto com hipoglicemia importante; insulina basal reduz sobretudo o jejum, a rápida sobretudo o pós-prandial; iDPP-4 e iSGLT2 têm efeito modesto; liraglutida reduz ~1,2 ponto com GI alto.
- TFG: metformina acima de 1000 mg com TFG 30-44 e sitagliptina acima de 50 mg com TFG < 50 acendem aviso de limite e elevam o risco; glibenclamida e insulinas têm mais hipoglicemia na DRC; a empagliflozina perde metade do efeito glicêmico com TFG 30-44.
- Cetoacidose: só insulina melhora pH, HCO₃⁻ e ânion gap (a rápida em dose alta fecha o gap, a basal sozinha não); metformina e empagliflozina agravam as barras de acidose láctica e cetoacidose.
- NÃO modela: desfechos cardiovasculares e renais, insulina EV contínua, reposição de potássio, hidratação, gestação, dieta, insulina combinada (basal + bolus ao mesmo tempo), seguimento além de 7 dias.

ARQUÉTIPOS (varie entre eles): (1) DM2 sem tratamento, obeso, com HOMA-IR alto; (2) DM2 com DCV/IC em uso de metformina (regimen, ic, hba1cTarget); (3) DRC G3b com sulfonilureia e hipoglicemias (regimen com glibenclamida, TFG 30-44); (4) cetoacidose diabética por abandono da insulina (ph, hco3, anionGap, K⁺ alto, peptídeo-C baixo); (5) idoso frágil com sobretratamento (regimen com sulfonilureia + metformina, HbA1c abaixo da meta, hba1cTarget 8.0-8.5).

COERÊNCIA OBRIGATÓRIA: scenario, baseLab, regimen, hba1cTarget e expectedDrugs precisam concordar entre si; o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora (ex.: a sulfonilureia com a menor HbA1c mas hipoglicemia alta; a pioglitazona na IC; a metformina acima do limite renal; o pH que normaliza com o ânion gap ainda aberto).`,

  "farmacoterapia-coagulacao": `Gere um caso clínico COMPLETO para o Simulador de Coagulação e Anticoagulantes (Farmacoterapia Laboratorial).
O simulador projeta, para o fármaco e a dose escolhidos pelo aluno, o coagulograma do 7º dia (INR, TTPa, Anti-Xa, plaquetas, fibrinogênio, D-dímero; a Hb é a do caso e não muda), o gráfico de 7 dias de INR, TTPa e Anti-Xa, as barras de risco de efeitos adversos e um banner de risco hemorrágico. O caso é usado em atividades em grupo (sala virtual): o aluno mexe na conduta, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array curto: "FA", "Prótese Valvar", "TVP", "DRC", "SCA", "Gestante", "Idoso frágil"...), diagnosis (descrição NEUTRA e curta do motivo da consulta, sem a conduta nem o escore calculado) }
- scenario: apresentação em 3-5 frases com idade, peso, comorbidades, anticoagulante em uso (com dose), creatinina/TFG, Hb e TODOS os valores do baseLab que o texto usar (INR, TTPa, plaquetas...). NUNCA escreva o diagnóstico, a conduta nem "precisa de X". Se o caso pedir um escore (CHA₂DS₂-VASc, 4Ts), traga só os dados de entrada.
- baseLab: { inr (number), ttpa (s), tp (s), antiXa (UI/mL), plaquetas (×10³/µL), fibrinogenio (mg/dL), dDimero (µg/mL FEU), hb (g/dL) }. Coerência obrigatória: INR alto só com varfarina ou hepatopatia; TTPa alto só com heparina ou coagulopatia; Anti-Xa >0 só com heparina, HBPM ou DOAC anti-Xa em uso.
- expectedDrugs: 1 a 3 nomes EXATOS da lista: "Varfarina", "Heparina NF (HNF)", "Enoxaparina", "Rivaroxabana", "Apixabana", "Dabigatrana", "Vitamina K (Fitomenadiona)", "Ácido Tranexâmico", "Protamina". NÃO use "Suspender varfarina", "Suspender HNF" nem "Pausa da rivaroxabana": essas condutas só existem nos casos nativos.
- clinicalTip: 1-2 frases com a conduta e seus limites.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.
- OPCIONAL: infusion: { hnfUnitsPerHour: number } quando o paciente está em HNF EV e a conduta é a protamina (a dose necessária é 1 mg por 100 UI das últimas 2 h; escreva a taxa de infusão também no scenario).

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Varfarina soma ≈0,3 de INR por mg/dia, com efeito pleno só no dia 7 (5 mg: INR 1,0 → 2,5; 10 mg → 4,0); a vitamina K reduz uma fração do excesso do INR e do TTPa (1 mg ≈ 36%, 2,5 mg ≈ 67%, 10 mg ≈ 99%); sobre INR 1,0 não faz nada.
- Enoxaparina: Anti-Xa ≈0,4 UI/mL por mg/kg/dia (1 mg/kg 12/12h ≈ 0,8); rivaroxabana ≈0,025 por mg/dia (30 mg/dia = 15 mg 12/12h); apixabana ≈0,08 por mg 12/12h; DOAC quase não altera o INR; heparinas e DOAC agem em ~1 dia.
- Protamina: neutraliza a HNF pela dose necessária; menos que isso deixa Anti-Xa e TTPa altos, e mais de 1,5× a necessária volta a prolongar o TTPa.
- NÃO modela: queda de plaquetas por HIT (imune, não por dose), ajuste renal das doses, CCP, plasma, transfusão, o efeito do D-dímero como resposta ao tratamento (cai pouco em 7 dias), cinética em horas nem seguimento além de 7 dias.

ARQUÉTIPOS (varie entre eles): (1) início de anticoagulação na FA não valvar (varfarina × DOAC); (2) INR supraterapêutico sem sangramento em varfarina; (3) TVP/TEP aguda (HBPM ou DOAC em dose de ataque); (4) sangramento em uso de HNF ou HBPM (protamina); (5) paciente com função renal reduzida ou peso extremo em DOAC/HBPM.

COERÊNCIA OBRIGATÓRIA: scenario, baseLab, expectedDrugs e clinicalTip precisam concordar entre si, e o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora (ex.: vitamina K 10 mg que normaliza o INR de uma prótese mecânica abaixo do alvo; INR de 1,3 que "parece subdose" no DOAC; D-dímero que continua alto na dose certa; protamina em excesso).`,

  "farmacoterapia-hemograma": `Gere um caso clínico COMPLETO para o Simulador de Hemograma e Condutas Hematológicas (Farmacoterapia Laboratorial).
O simulador projeta, para a prescrição montada pelo aluno (até 4 itens, cada um com dose), 56 dias de evolução (dias 0, 1, 2, 3, 5, 7, 10, 14, 21, 28, 42 e 56; o dia 0 é 1 h depois da conduta): Hb, VCM, leucócitos, neutrófilos absolutos, plaquetas, reticulócitos e ferritina, mais índices de risco (infecção grave se neutrófilos < 500; sangramento se plaquetas < 50; dano neurológico se B12 < 200) e barras de efeitos adversos.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), specialGroup (array curto: "Pós-QT", "Gestante", "Idoso", "Vegetariano estrito"... ou []) }
- scenario: apresentação em 3-5 frases com idade, peso, queixa, sinais de gravidade ou estabilidade (PA, FC, febre, sangramento) e TODOS os valores do baseLab que o texto usar. NUNCA escreva o diagnóstico, a conduta nem "precisa de X".
- baseLab: { hb (g/dL), ht (%), vcm (fL), hcm (pg), chcm (g/dL), rdw (%), leucocitos (/mm³), neutrofilos (/mm³), linfocitos, monocitos, eosinofilos, basofilos (todos absolutos em /mm³ e a soma dos cinco diferenciais igual ao total de leucócitos), plaquetas (×10³/mm³: 18 significa 18.000), reticulocitos (%), ferritina (ng/mL), ferro (µg/dL), tibc (µg/dL), b12 (pg/mL), folato (ng/mL) }. Coerência obrigatória: VCM < 80 com ferritina < 30 só na ferropenia; VCM > 100 com B12 < 200 ou folato < 4 só na megaloblástica; neutropenia febril com neutrófilos < 500; plaquetopenia imune com Hb e leucócitos normais.
- expectedDrugs: 1 a 3 nomes EXATOS da lista: "Sulfato Ferroso", "Ferro IV (Sacarato)", "Ácido Fólico", "Vitamina B12 (Cianocobalamina)", "Eritropoetina (EPO)", "Filgrastim (G-CSF)", "Ácido Tranexâmico", "Transfusão CH", "Transfusão Plaquetas", "Prednisona", "Imunoglobulina EV (IgIV)", "Cefepima", "Imatinibe".
- clinicalTip: 1-2 frases com a conduta, seus limites e o que não se deve fazer.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.
- OPCIONAL: naturalCourse: { neutrofilos: { target: number, days: number }, leucocitos: { target, days }, plaquetas: { target, days } } quando a citopenia é transitória (ex.: neutropenia pós-quimioterapia que se recupera sozinha em ~2 semanas); sem ele a contagem fica parada.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Ferro: o oral (sat. em 120 mg Fe elem/dia) normaliza a Hb em ~6-8 semanas se a ferritina < 30 (pico de reticulócitos nos dias 7-14); a ferritina só sobe depois; o IV (dose total do esquema, o efeito pleno exige cobrir o déficit de Ganzoni = peso × (13 − Hb) × 2,4 + 500) age mais rápido. Sem ferropenia (ferritina ≥ 30), ferro quase não faz efeito.
- B12 (≥ 1.000 mcg) corrige Hb, VCM, leucócitos, neutrófilos e plaquetas em ~8 semanas e o índice neurológico melhora devagar; o ácido fólico só funciona com folato < 4 e, se a B12 está baixa, melhora parte do hemograma e piora o índice neurológico.
- EPO: só responde com Hb < 10 e ferro/B12/folato adequados (efeito a partir do dia 14). Transfusão de hemácias: +1 g/dL por unidade (corrigido pelo peso), imediato, suprime os reticulócitos e não trata a causa.
- G-CSF: neutrófilos sobem em 2-4 dias; dose acima de 5 mcg/kg só aumenta dor óssea. Cefepima: reduz o índice de infecção grave desde o dia 0 (só aparece se neutrófilos < 500). Prednisona (1 mg/kg) e IgIV (1 g/kg): só funcionam na plaquetopenia isolada (plaquetas < 100, leucócitos ≥ 4.000, Hb ≥ 11); IgIV sobe em 1-3 dias e some em 2-3 semanas; prednisona sobe em 1-2 semanas e a maior parte da resposta se perde depois do desmame. Transfusão de plaquetas: horas a dias (menos de 1 dia na plaquetopenia imune). Ácido tranexâmico: só reduz o índice de sangramento, não muda a contagem. Imatinibe 400 mg: leucócitos > 50.000 caem em ~6 semanas.
- NÃO modela: hidroxiureia, corticoide em plaquetopenia secundária, antifúngico, culturas, sangramento além do índice, seguimento além de 56 dias, resposta molecular (BCR-ABL).

ARQUÉTIPOS (varie entre eles): (1) anemia ferropriva com perda crônica; (2) anemia megaloblástica por B12 (dieta ou perniciosa) com neuropatia; (3) neutropenia febril pós-quimioterapia; (4) plaquetopenia imune com sangramento mucoso; (5) leucocitose extrema com esplenomegalia (LMC); (6) anemia de doença crônica ou mista (ferritina alta, EPO sem resposta ao ferro).

COERÊNCIA OBRIGATÓRIA: scenario, baseLab, expectedDrugs e clinicalTip precisam concordar entre si, e o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora (ex.: transfusão que sobe a Hb mas não trata a causa; folato isolado que melhora o hemograma e piora o índice neurológico; G-CSF que não substitui o antibiótico).`,

  "dispensacao-344": `Gere um caso clínico COMPLETO para o Simulador de Dispensação de Medicamentos Controlados (Portaria 344/98 - ANVISA).
O caso simula um paciente chegando ao balcão da farmácia com uma prescrição de medicamento controlado. O estudante deve verificar a prescrição, identificar erros e decidir se dispensa ou não.

O JSON deve conter EXATAMENTE estas propriedades:
- title: título descritivo do caso
- difficulty: "Fácil"|"Médio"|"Difícil"
- tipo: "A"|"B"|"C" (A = Notificação Amarela / Lista A entorpecentes, B = Notificação Azul / Lista B psicotrópicos, C = Receita Controle Especial / Lista C1)
- paciente: { nome (string), idade (number), queixa (string - motivo da ida à farmácia), comportamento (string - como o paciente se comporta no balcão) }
- prescricao: objeto com campos da prescrição preenchidos. Para tipo A ou B: { uf, numero, emitente: {nome, crm, endereco}, paciente: {nome, endereco}, medicamento, quantidade, posologia, data, assinatura (boolean) }. Para tipo C: { emitente: {nome, crm, crf, endereco}, paciente: {nome, endereco}, medicamentos (array de {nome, quantidade, posologia}), data, assinatura (boolean), segundaVia (boolean) }
- errosCampos: array de { campo (string - nome do campo), correto (boolean - se o campo está correto), detalhe (string - explicação), artigo (string opcional - artigo da Portaria 344 relevante) }. Inclua pelo menos 2-3 erros propositais na prescrição (data vencida, campo ausente, quantidade acima do permitido, UF diferente, falta de segunda via, etc.)
- perguntasLegais: array de { pergunta (string), opcoes (array de 4 strings), correta (number 0-3 indicando índice da resposta correta), explicacao (string), artigo (string opcional) }. Inclua 3-4 perguntas sobre: validade da notificação (30 dias para A, 30 dias para B, 30 dias para C), quantidade máxima permitida (A: 30 dias de tratamento ou 5 ampolas; B: 60 dias ou 5 ampolas; C: 60 dias, max 3 substâncias), retenção de vias, regras de UF.
- decisaoCorreta: "dispensar"|"recusar"|"parcial"
- justificativaCorreta: string explicando por que a decisão correta é essa, citando artigos da Portaria 344
- orientacoes: array de { texto (string - item de orientação ao paciente), correta (boolean - se deve ser marcado como correto) }. Inclua orientações sobre: uso correto, armazenamento, não compartilhar, efeitos adversos, retorno ao médico. Pelo menos 6 itens, 4 corretos e 2 incorretos (distratores).
- narrativa: string com 2-3 frases descrevendo o cenário no balcão da farmácia

REGRAS FARMACÊUTICAS (Portaria 344/98):
- Lista A (entorpecentes): Notificação de Receita A (amarela), validade 30 dias, máximo 30 dias de tratamento ou 5 ampolas
- Lista B (psicotrópicos): Notificação de Receita B (azul), validade 30 dias, máximo 60 dias de tratamento ou 5 ampolas
- Lista C1 (controle especial): Receita de Controle Especial (branca, 2 vias), validade 30 dias, máximo 60 dias, máximo 3 substâncias por receita
- Campos obrigatórios: emitente (nome, inscrição profissional, endereço), paciente (nome, endereço), medicamento, quantidade, posologia, data, assinatura
- Notificações A e B: restritas à UF de emissão (salvo exceções)
- Retenção: A retém na farmácia; B retém 1 via; C retém 1ª via na farmácia

Varie entre diferentes medicamentos controlados reais: morfina, codeína, metilfenidato, clonazepam, diazepam, zolpidem, pregabalina, tramadol, etc.
Varie os tipos de erro: data vencida, campo incompleto, quantidade excessiva, UF diferente, prescritor não habilitado, falta de via, associação proibida.`,

  "manejo-dor": `Gere um caso clínico COMPLETO para o Simulador de Manejo da Dor e Analgesia (Farmacologia Clínica).
O simulador mostra, em 72 h, a curva de EVA (dor), a concentração plasmática, 8 barras de risco (Constipação, Náusea, Dep. Resp., Nefrotox., Hepatotox., Sedação, Neurotox., Risco CV/PA) e os sinais vitais, para um esquema que o aluno monta: fármaco, via, dose, intervalo, adjuvante, não-opioide associado e interruptores de insuficiência renal e hepática. O caso é usado em atividades em grupo com "Modo Desafio": o aluno testa esquemas, lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), comorbidities (array de strings curtas) }
- painType: "aguda" | "neuropatica" | "fibromialgia" | "oncologica"
- scenario: 100 a 150 palavras com a apresentação clínica, a dor (localização, caráter, tempo) e o ESQUEMA ATUAL com fármaco, dose e intervalo (por exemplo, "usa dipirona 1 g 6/6 h"), coerente com initialEVA. NUNCA escreva o diagnóstico da dor, a conduta esperada nem o fármaco ideal.
- initialEVA: number de 1 a 10: a EVA que o paciente refere COM o esquema atual descrito no scenario.
- painBaseline: number de 1 a 10 (OPCIONAL): a EVA sem tratamento nenhum, que o motor usa como ponto de partida; deve ser maior ou igual a initialEVA. Se omitir, o motor usa initialEVA.
- expectedDrug: nome EXATO do fármaco principal esperado: "Paracetamol", "Ibuprofeno", "Dipirona", "Codeína", "Tramadol", "Morfina", "Fentanil TD" ou "Metadona".
- expectedAdjuvant: "Nenhum" | "Gabapentina 300mg" | "Pregabalina 75mg" | "Duloxetina 60mg" | "Amitriptilina 25mg"
- expectedNonOpioid: "Nenhum" | "Dipirona 1 g 6/6 h" | "Paracetamol 1 g 6/6 h" | "Ibuprofeno 400 mg 8/8 h" (OPCIONAL): o não-opioide que deve ser mantido junto do opioide.
- tolerance: { drug: "Morfina"|"Fentanil TD"|"Metadona"|"Codeína"|"Tramadol", level: number de 0,5 a 0,8, cross: 0,5 } (OPCIONAL, SOMENTE no arquétipo de tolerância a opioide em uso crônico; o scenario deve citar o opioide e a dose em uso há semanas)
- clinicalTip: 1-2 frases com a conduta e os limites de segurança.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Dose diária e máximo diário: paracetamol 4000 mg, dipirona 4000 mg, ibuprofeno 3200 mg, tramadol 400 mg, codeína 360 mg. Opioides fortes não têm teto de analgesia, só de segurança.
- O "Equivalente em morfina oral" aparece para opioides: 30 mg de morfina 4/4 h (180 mg/dia) equivalem a fentanil TD 75 mcg/h e a metadona 7,5 mg 8/8 h.
- Dor neuropática e fibromialgia respondem pouco a analgésicos simples e opioides; adjuvantes (duloxetina, pregabalina, gabapentina, amitriptilina) fazem a diferença. Na fibromialgia, opioides rendem pouco e custam risco.
- Dor oncológica intensa pede opioide forte; fentanil TD e metadona demoram a atingir o efeito (fentanil em 24 h; metadona acumula por 5 a 7 dias).
- Insuficiência renal: tramadol, codeína e morfina acumulam (Cp e Neurotox. sobem); fentanil TD não forma metabólitos ativos.
- Tramadol com duloxetina ou amitriptilina soma Neurotox. (interação serotoninérgica). AINEs elevam Nefrotox. e Risco CV/PA; paracetamol em dose cheia eleva Hepatotox.
- Via EV da morfina tem biodisponibilidade 3 vezes maior que a oral.

ARQUÉTIPOS (varie entre eles): (1) dor aguda pós-operatória com esquema insuficiente (subir de degrau mantendo o não-opioide); (2) dor neuropática em paciente com comorbidades que pesam na escolha do adjuvante (HAS, depressão, idoso, obesidade); (3) fibromialgia com insônia ou síndrome do intestino irritável; (4) dor oncológica mista (óssea + neuropática) com tramadol no máximo; (5) dor oncológica com tolerância e neurotoxicidade (mioclonias, náuseas) à morfina, pedindo rotação; (6) insuficiência renal em uso de opioide com metabólito ativo.

REGRAS DE COERÊNCIA:
- Os valores citados no scenario (doses, EVA, função renal) devem ser os mesmos usados nos campos do JSON.
- Se painType for "fibromialgia", expectedDrug deve ser um analgésico simples e expectedAdjuvant NÃO pode ser "Nenhum".
- Se houver insuficiência renal, cite a creatinina ou o ClCr no scenario e, nesse caso, expectedDrug não pode ser Morfina nem Codeína.
- Não inclua campo "challenges" nem "validator": os desafios do Modo Desafio são fornecidos pelo sistema.

Retorne APENAS o JSON puro.`,

  "inflamacao-aines": `Gere um caso clínico COMPLETO para o Simulador de Inflamação e Anti-inflamatórios (Farmacologia Clínica).
O SIMULADOR (Inflamação e Anti-inflamatórios, Farmacologia Clínica): o aluno monta um esquema (fármaco, dose por administração, intervalo, via, gastroproteção com IBP para AINEs, tempo de uso e horário da dose para corticoides, interruptor de DMARD, interruptores de comorbidades) e lê, em 72 h: a EVA (média 48–72 h e valor em 72 h), a inflamação (% do basal), a concentração plasmática (100 = exposição da dose diária de referência), 7 barras de risco (GI, CV, Renal, Ósseo, Eixo HPA, Imune, Abstinência) e os sinais vitais (PA, FC, TFG, glicemia e, na AR, rigidez matinal). O caso é usado em atividades em grupo com "Modo Desafio": o aluno testa esquemas, lê os números e decide.

FÁRMACOS DO SIMULADOR (dose por administração; dose diária = dose × 24 ÷ intervalo):
- AINEs: Ibuprofeno 200–800 mg 6 a 8 h (teto 3200 mg/dia); Naproxeno 250–750 mg 12/12 h (teto 1500); Diclofenaco 25–75 mg 8 a 12 h (teto 150); Celecoxibe 100–400 mg 12 a 24 h (teto 400); Meloxicam 7,5–15 mg 24/24 h (teto 15); Diclofenaco gel 1–4 g por aplicação, 6 a 12 h (gel 1%, 10 mg/g; teto 16 g/dia; absorção sistêmica 6%).
- Corticoides (comparados pelo equivalente em prednisona: hidrocortisona 0,25; prednisona e prednisolona 1; metilprednisolona 1,25; dexametasona 6,67): Hidrocortisona, Prednisona (1–60 mg), Prednisolona, Metilprednisolona, Dexametasona.

O QUE O MOTOR MOSTRA (escreva o caso para que a conduta esperada produza um efeito visível):
- Analgesia satura com menos exposição que a ação anti-inflamatória. Na AR os AINEs rendem pouco (25%); corticoide em 7,5–10 mg de prednisona controla melhor, e a dose noturna reduz a rigidez matinal.
- IBP reduz o GI dos AINEs em cerca de 65%; úlcera prévia multiplica o GI; HAS multiplica o CV; DRC multiplica o Renal; AINEs elevam PA e reduzem a TFG proporcionalmente à dose diária.
- Corticoides: PA e glicemia dependem da dose; Ósseo, Eixo HPA e Imune dependem do tempo de uso; abaixo de 5 mg de prednisona-equivalente com tempo de uso longo surge a Abstinência (a EVA sobe sem a inflamação subir).
- Não são modelados: ajuste renal fino, interações medicamentosas além das informadas em "interactions", hemorragia digestiva real, osteonecrose, catarata e glaucoma.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg, number), sex ("M"|"F"), comorbidities (array de strings curtas). Para acionar os interruptores do motor, escreva as comorbidades com estes termos: "HAS", "Úlcera péptica prévia", "DRC", "Osteopenia" ou "Osteoporose", "Diabetes" }
- condition: "osteoartrite" | "artrite-reumatoide" | "desmame-corticoide"
- scenario: 80 a 150 palavras com a apresentação clínica, os medicamentos em uso (com doses) e os números relevantes (PA, TFG, EVA), coerentes com os campos abaixo. NUNCA escreva o diagnóstico, a conduta nem o fármaco ideal.
- initialEVA: number de 1 a 10 (a EVA referida com o esquema descrito no scenario)
- expectedDrug: nome EXATO do fármaco esperado: "Ibuprofeno", "Naproxeno", "Diclofenaco", "Celecoxibe", "Meloxicam", "Diclofenaco gel", "Hidrocortisona", "Prednisona", "Prednisolona", "Metilprednisolona" ou "Dexametasona"
- gastroprotection: boolean (true se a conduta esperada é um AINE oral com IBP)
- clinicalTip: 1-2 frases com a conduta, a dose e os limites de segurança
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.
Campos OPCIONAIS do motor (inclua apenas quando o arquétipo pedir):
- current: { drug: nome exato, dose: number por administração, interval: number em horas } (esquema em curso ao abrir o caso; a initialEVA vale para ele; use em casos de corticoide crônico e desmame)
- interactions: { gi?: number, renal?: number, pa?: number, label: string } (multiplicadores de risco de medicamentos em uso: BRA/IECA + diurético → renal 1.5 e pa 1.3; ISRS → gi 1.5; β-bloqueador → pa 1.3; label de uma frase)
- baseTfg: number (TFG basal em mL/min; padrão 90; idosos 60 a 75)
- monthsOfUse: number (tempo de uso do corticoide: 0.1, 0.5, 1, 3, 6, 12 ou 24 meses; padrão 1)
- morningStiffnessMin: number (minutos de rigidez matinal na AR ativa, 60 a 120; mostra o cartão de rigidez e o seletor de horário)
- dmardControl: number de 0 a 0.8 (fração da AR controlada pelo DMARD; 0 se o DMARD foi iniciado há poucas semanas; mostra o interruptor de DMARD)
- ibpEmUso: boolean (true se o paciente já toma IBP)

ARQUÉTIPOS (varie entre eles): (1) OA de joelho com risco GI/CV/renal pedindo a escolha de AINE e a gastroproteção; (2) OA em idoso polimedicado, em que o gel é preferível; (3) AR ativa iniciando ponte com corticoide (dose e horário); (4) corticoide crônico com efeitos adversos dose- e tempo-dependentes; (5) desmame de corticoide com síndrome de abstinência (inflamação baixa, EVA sobe).

REGRAS DE COERÊNCIA:
- Os valores citados no scenario devem ser os mesmos dos campos do JSON.
- condition "desmame-corticoide": use current com um corticoide, monthsOfUse ≥ 6 e dmardControl ≥ 0.5; initialEVA baixo (2 a 4).
- AR com corticoide: expectedDrug de corticoide e gastroprotection false. OA com AINE oral de risco GI: gastroprotection true.
- Não inclua campo "challenges" nem "validator": os desafios do Modo Desafio são fornecidos pelo sistema.

Retorne APENAS o JSON puro.`,

  "infeccoes-antibioticos": `Gere um caso clínico COMPLETO para o Simulador de Infecções e Antibioticoterapia (ITU, diarreia infecciosa e C. difficile). O simulador projeta 7 dias: carga bacteriana (log10 UFC/mL), concentração do antibiótico no sítio da infecção (urina ou intestino) contra a MIC, sinais vitais (temperatura, FC, leucócitos, PCR) e riscos de efeitos adversos, e mostra um card de cobertura do agente. O caso é usado em atividades em grupo com "Modo Desafio": o aluno mexe na prescrição (fármaco, dose, intervalo, hidratação, grupo especial), lê os números e decide.

O JSON deve conter EXATAMENTE estas propriedades:
- title: "Caso IA: Nome do paciente"
- difficulty: "Fácil"|"Médio"|"Difícil"
- patient: { name (nome brasileiro), age (number), weight (kg), sex ("M"|"F"), specialGroup (array: "Gestante", "Idoso", "DRC", "Criança", "Cateter vesical", "Imunossuprimido" ou vazio) }
- infectionType: "itu-nao-complicada" | "itu-complicada" | "pielonefrite" | "diarreia-aquosa" | "disenteria" | "c-difficile"
- scenario: apresentação em 3-5 frases com história, exame físico e valores laboratoriais. NUNCA escreva o diagnóstico etiológico, o agente nem a conduta ("o aluno deve...", "deve ser evitada..."): apenas achados e valores.
- labResults: { nitrito (boolean), esterase (boolean), leucocitos (string), urocultura (string, com o antibiograma quando houver), coprocultura (string), leucocitosFecais (boolean), toxinaCD (boolean) } (apenas os campos pertinentes ao caso)
- initialBacterialLoad: número entre 4 e 8 (log10 UFC/mL)
- cobertura: { agentes (texto: agente(s) provável(is) e o padrão de sensibilidade/resistência do antibiograma), adequada (array de nomes EXATOS da lista abaixo), parcial (array opcional), semAlvo (boolean opcional: true quando não há agente bacteriano a tratar, como na diarreia aquosa; nesse caso adequada = []) }. O que não estiver em adequada nem em parcial é tratado como sem atividade (carga não cai, mesmo com concentração acima da MIC).
- evolucao (opcional, só para casos em duas fases, como diarreia aquosa que evolui para disenteria): { label ("Evolução: dia 3"), texto (o que muda, com a coprocultura), infectionType, initialBacterialLoad, cobertura (mesmo formato) }
- antibioticoCausador (opcional, só em c-difficile): nome do antibiótico que originou o quadro (ex.: "Clindamicina"); o simulador cria a chave "Suspender" e, com o causador mantido, a carga estaciona acima da faixa de erradicação
- expectedDrug: 1 nome EXATO da lista abaixo (na diarreia aquosa, "SRO (Soro de Reidratação)")
- expectedHydration: boolean
- clinicalTip: 1-3 frases com a conduta ideal e seus limites.
- references: 1 a 3 referências REAIS (autor, periódico, ano). Não invente.

FÁRMACOS DO SIMULADOR (use os nomes exatamente assim): Nitrofurantoína, Fosfomicina, SMX-TMP, Ciprofloxacino, Norfloxacino, Amoxicilina, Cefalexina, Ceftriaxona, Ertapenem, Azitromicina, Metronidazol, Doxiciclina, Vancomicina oral, SRO (Soro de Reidratação).

O QUE O SIMULADOR CONSEGUE MOSTRAR (escreva o caso para que a conduta esperada produza um efeito visível):
- Cobertura adequada mata a bactéria no ritmo do fármaco; parcial reduz a morte a 40%; sem atividade não reduz a carga. A concentração pode passar da linha de MIC e, mesmo assim, não haver efeito: resistência e fora do espectro aparecem só no card de cobertura.
- Nitrofurantoína e fosfomicina concentram-se na urina e na bexiga e NÃO alcançam o parênquima renal: em infectionType "pielonefrite" falham mesmo se constarem como adequadas. Em DRC, a nitrofurantoína perde concentração urinária.
- β-lactâmicos (amoxicilina, cefalexina) são tempo-dependentes: intervalos longos deixam a carga oscilar. Fosfomicina é dose única.
- Chaves de grupo especial: Gestante (aviso e barra de Teratogenicidade para SMX-TMP, fluoroquinolonas, metronidazol, doxiciclina), Idoso (dobra a tendinite das fluoroquinolonas), DRC, Imunossuprimido. A hidratação (ou escolher a SRO) baixa FC e temperatura, sem mudar a carga bacteriana.
- Em semAlvo a carga é fixa e os marcadores ficam em quadro leve: o antibiótico só soma risco.
- O simulador NÃO modela idade gestacional, alergias, sódio, creatinina, imagem nem adesão: não construa a pergunta em torno deles como desfecho a observar.

ARQUÉTIPOS (varie entre eles): (1) cistite com antibiograma e resistência local (qual 1ª linha); (2) pielonefrite com germe resistente (ESBL, fluoroquinolona ou cefalosporina inativas, carbapenêmico adequado); (3) ITU em gestante, idoso ou DRC; (4) diarreia aquosa que evolui para disenteria (evolucao com coprocultura); (5) C. difficile com antibiótico causador (antibioticoCausador) e episódio grave.

COERÊNCIA OBRIGATÓRIA: scenario, labResults, cobertura, expectedDrug e infectionType precisam concordar (expectedDrug deve estar em cobertura.adequada, ou ser a SRO quando semAlvo); o caso precisa permitir pelo menos uma decisão em que os números do simulador sustentem a conduta correta e desmintam uma conduta tentadora.

MODO DESAFIO: os desafios deste simulador seguem o padrão "mexe no simulador → lê o resultado → interpreta → decide em grupo". Nunca perguntas de memorização; alternativas de comprimento parecido, com a correta variando de posição e sem absolutos (sempre/nunca/apenas).`,

  "cadeia-suprimentos": `Gere um caso COMPLETO para o Simulador de Gestão da Cadeia de Suprimentos Farmacêuticos (Assistência Farmacêutica no SUS: seleção, programação, aquisição, armazenamento, distribuição e dispensação).
O aluno mexe numa bancada (marca itens, ajusta parâmetros, escolhe condutas), lê indicadores que o MOTOR calcula, interpreta e decide em grupo. Você fornece só os DADOS de entrada da etapa indicada em "ETAPA OBRIGATÓRIA" (no fim deste prompt): o motor calcula ruptura, custos, coberturas etc., então NÃO escreva resultados calculados nem o gabarito.

Contexto fixo: município fictício de Vale do Sol (60 mil habitantes, 8 UBS, uma Central de Abastecimento Farmacêutico, CAF). Varie o medicamento e a situação. Preços e quantidades são ilustrativos, mas plausíveis. Use medicamentos reais do SUS. Normas só se você tiver certeza que existem (RENAME, Lei 14.133/2021, IN SEGES/ME 65/2021, RDC 430/2020, RDC 471/2021, RDC 44/2009, Lei 9.787/1999, Portaria 344/98, Manual de Rede de Frio do PNI).

O JSON deve conter EXATAMENTE:
- title: "Caso IA: ..." (título descritivo)
- difficulty: "Fácil"|"Médio"|"Difícil"
- etapa: "selecao"|"programacao"|"aquisicao"|"armazenamento"|"distribuicao"|"dispensacao" (a etapa obrigatória)
- patient: { name: (o setor/comissão/unidade em foco), diagnosis: "<Etapa> · <resumo em uma frase>" }
- scenario: 3 a 6 frases com o papel do aluno, o contexto e a TAREFA, com os números do caso. Sem entregar a conduta correta.
- clinicalTip: 1-2 frases (a lição da etapa, para o professor)
- references: 1 a 3 referências REAIS (norma ou publicação). Não invente.
- expectedDrugs: array com o(s) item(ns) em foco (texto livre)
- e o objeto da etapa, com o nome da etapa como chave:

ETAPA "selecao" → "selecao": {
  orcamentoAnual (number, R$),
  necessidades: [{ id, label, pacientes }] (3 a 6; ids curtos e únicos),
  itens: [{ id, nome, classe, necessidade (id de uma necessidade), rename (boolean), emUso (boolean), precoUnit (R$ por unidade), unidMes (unidades por paciente por mês), usuarios (number), migraDe (id do item substituído; OPCIONAL, só em solicitações), evidencia (1 frase real), alerta (OPCIONAL) }] (7 a 14 itens)
}
Regras: itens emUso=true formam o elenco atual, com custo dentro do orçamento; inclua 3 a 4 solicitações (emUso=false), com pelo menos UMA legítima (na RENAME, cobre uma necessidade que o elenco atual não cobre e cabe no saldo) e as outras recusáveis (fora da RENAME, duplicam a classe de um item do elenco, custam muito mais). O elenco atual NÃO pode cobrir todas as necessidades (deve haver uma lacuna). Duas solicitações NÃO podem ser legítimas ao mesmo tempo dentro do saldo.

ETAPA "programacao" → "programacao": { itens: [{ id, nome, apresentacao, unidade, precoUnit, trMeses (1, 2 ou 3), validadeMeses (validade do lote na entrega, ≥ 4), estoqueInicial, validadeEstoqueInicial (meses, ≥ 1), consumoHist (12 números, jan→dez do ano anterior), diasFalta (12 inteiros de 0 a 20), demanda (12 números: a demanda real dos 12 meses seguintes), capacidade (unidades), nota (OPCIONAL) }] } (2 a 4 itens)
Regras: um item estável (baseline), um sazonal cujo histórico teve meses de falta (diasFalta > 0 nos meses de pico, com consumoHist menor que a demanda real desses meses, para que a média bruta subestime), e, se possível, um de validade curta ou capacidade limitada. estoqueInicial ≥ trMeses × demanda do primeiro mês. O caso PRECISA ser resolvível: deve existir configuração (CMM bruto/6 meses/corrigido, segurança 0 a 2 meses, intervalo 3, 4, 6 ou 12 meses, no máximo 4 pedidos por ano) sem ruptura, sem vencimento e sem passar da capacidade.

ETAPA "aquisicao" → "aquisicao": {
  itemNome,
  cotacoes: [{ id, fonte, valor, detalhe }] (6 a 8; inclua cotações comparáveis e recentes e 2 a 3 que NÃO representam preço praticado: teto CMED, compra emergencial, ata vencida),
  propostas: [{ id, fornecedor, precoUnit, validadeMeses, prazoEntregaDias, documentacaoOk (boolean), pendencia (texto, OPCIONAL) }] (4 a 6; as mais baratas devem descumprir o edital por motivos diferentes: documentação sanitária, validade, prazo; pelo menos uma proposta apta),
  edital: { validadeMinimaMeses, prazoMaximoEntregaDias },
  parcelamento: { quantidadeAnual, precoUnit (preço da proposta apta vencedora), freteEntrega (R$ por entrega), taxaManutencaoMes (fração, ex.: 0.01), validadeMeses, mesesSeguranca, capacidade (unidades que a câmara comporta) }
}
Regras: escolha frete, taxa e capacidade para que o menor custo total NÃO caiba na capacidade (o aluno precisa escolher a menor opção viável entre 1, 2, 3, 4, 6 e 12 entregas).

ETAPA "armazenamento" → "armazenamento": {
  tempInicialC (ex.: 5), taxaSubidaCporH (0.6 a 1.6), ambienteC (28 a 34), retornoEnergiaH (hora em que a energia volta, 20 a 32), taxaResfriamentoCporH, limiteSuperiorC (8), limiteInferiorC (2), chegadaEquipeH (hora em que a equipe chega; maior que a hora em que a câmara cruza o limite superior),
  itens: [{ id, nome, quantidade, unidade, valorUnit, dado: { tipo: "limite"|"pni"|"semDado", tempMaxC (só em "limite"), descricao } }] (2 a 4)
}
Regras: pelo menos um item com dado.tipo "limite" cuja tempMaxC seja cruzada dentro da janela de transferência (a conduta muda conforme a hora da transferência), um imunobiológico do PNI ("pni") e/ou um item "semDado". A descricao do "limite" é dado do fabricante DO LOTE DO CENÁRIO; não invente estabilidade de fármacos reais que você não conhece: prefira dados sobre insulina (fora da refrigeração a até 25 °C por até 28 dias) ou declare como dado do cenário.

ETAPA "distribuicao" → "distribuicao": { itemNome, unidade, disponivelCAF, coberturaAlvoMeses (1.5), limiteRiscoDias (30), passo (100), ubs: [{ id, nome, cmm, saldo, capacidade, nota (OPCIONAL) }] } (4 a 8 unidades)
Regras: disponivelCAF MENOR que o déficit total (soma de max(0, cmm × coberturaAlvoMeses − saldo)); o rateio proporcional ao déficit precisa deixar todas as unidades com pelo menos 30 dias e com cobertura próxima (maior ÷ menor ≤ 1,25), sem passar da capacidade de nenhuma; uma unidade pequena com capacidade baixa, e unidades com saldos bem diferentes.

ETAPA "dispensacao" → "dispensacao": { hoje (AAAA-MM-DD), paciente (texto), receitaEmitidaEm (AAAA-MM-DD), prescritor, regraLocal (texto do protocolo municipal), itens: [{ id, nome, posologia (texto), dosePorTomada, vezesDia, dias, antimicrobiano (boolean, OPCIONAL), usoContinuo (boolean, OPCIONAL), lotes: [{ id, lote, validade (AAAA-MM-DD), saldo }], observacaoEstoque (OPCIONAL) }] } (2 a 4 itens)
Regras: receita de antimicrobiano vale 10 dias (RDC 471/2021): inclua um caso com receita vencida OU um item sem estoque, e pelo menos um item a dispensar cujo lote correto seja o que vence primeiro ENTRE OS QUE COBREM o tratamento (um lote mais antigo vence antes do fim do tratamento). Para item sem estoque use lotes: [] e observacaoEstoque com a previsão.

QUALIDADE: valores plausíveis e coerentes entre si; nomes de itens e unidades reais; não repita o mesmo item de um caso para outro; nenhum gabarito no scenario.`,
};

// ─── Desafios do Modo Desafio para casos criados por IA nos simuladores nativos com motor ───
// Esses simuladores têm desafios escritos à mão por caso nativo; um caso novo precisa dos seus (senão herdaria os do caso 0, de
// outro paciente). A IA escreve 4 desafios de múltipla escolha com os dados DESTE caso; o código valida a forma, embaralha as
// alternativas e confere o padrão (comprimento, absolutos, números), com uma revisão. A página lê case_data.challenges (useAICaseChallenges).
const SLUGS_COM_DESAFIOS_POR_CASO = new Set([
  "farmacoterapia-acido-base", "farmacoterapia-coagulacao", "farmacoterapia-dislipidemia", "farmacoterapia-glicemia", "farmacoterapia-hemograma",
  "farmacoterapia-hepatopatia", "farmacoterapia-infeccao-lab", "farmacoterapia-renal", "infeccoes-antibioticos", "inflamacao-aines", "manejo-dor", "tratamento-asma",
]);

const PROMPT_DESAFIOS = `Você escreve os desafios do Modo Desafio de um simulador clínico. O aluno MEXE no simulador (escolhe fármaco/conduta, dose, liga chaves), LÊ o resultado, INTERPRETA e DECIDE em grupo. Escreva 4 desafios de múltipla escolha sobre ESTE caso (JSON abaixo), todos respondíveis só com os dados do caso e raciocínio clínico.

MIX OBRIGATÓRIO (um de cada): (1) comparação de duas condutas: qual sustenta a decisão para ESTE paciente; (2) armadilha do número bonito: algo que parece melhorar um valor sem tratar a causa; (3) segurança/contraste: o que muda a conduta neste paciente (função renal/hepática, idade, gestação, interação, resistência); (4) revisão de prescrição com 3 itens em frase de estrutura idêntica nas 4 alternativas, cada distrator errando um item diferente.

REGRAS:
- Cada enunciado traz os números do caso, manda testar no simulador UMA conduta por vez (use só os nomes de fármacos/condutas que aparecem no caso) e comparar o indicador principal do simulador, e termina com "Discutam em grupo..." e a pergunta. NUNCA afirme valores que só o simulador calcularia: use apenas números que estão no JSON do caso.
- "context": uma frase "Onde fica cada coisa" só se você tiver certeza dos nomes na tela; caso contrário, omita.
- 4 alternativas de comprimento parecido (±10%), a correta NÃO pode ser a mais longa nem a mais curta, todas aceitam o mesmo fato observado e diferem na leitura/decisão; sem absolutos (sempre, nunca, apenas, somente); sem "todas/nenhuma das anteriores"; todas citam o mesmo tipo de dado; cada distrator com UM erro definido (leitura parcial, mecanismo errado, limiar errado, conduta que ignora o contexto).
- correctIndex varia entre os 4 desafios (não repita a mesma posição).
- explanation: usa os números do caso, refuta cada erro tentador e termina na conduta. reference só se você tiver certeza de que a fonte existe (diretriz/artigo real), senão omita.
- Sem perguntas de memorização ("qual o mecanismo de..."). Coerência clínica acima de tudo: conduta e dados do caso têm de concordar.

Retorne APENAS JSON puro: {"challenges":[{"type":"mcq","context":"...","question":"...","options":["","","",""],"correctIndex":0,"explanation":"...","reference":"..."}]}`;

async function gerarDesafiosDoCaso(userId: string, slug: string, caso: Record<string, any>): Promise<any[] | null> {
  const { challenges: _ignorado, ...semDesafios } = caso;
  const pedir = async (extra: string): Promise<any> => {
    const { data } = await callAI({ userId, promptType: "case-generate",
      messages: [
        { role: "system", content: "Você é um especialista em farmácia clínica e em educação baseada em casos. Retorne APENAS JSON válido, sem markdown." },
        { role: "user", content: PROMPT_DESAFIOS + "\n\nSIMULADOR: " + slug + "\nCASO:\n" + JSON.stringify(semDesafios) + extra },
      ],
      temperature: 0.6,
      model: "google/gemini-3-flash-preview",
    });
    const txt = (data.choices?.[0]?.message?.content || "").trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
    return JSON.parse(txt)?.challenges;
  };
  try {
    let v = validarDesafiosIA(await pedir(""));
    const problemas = v.avisos;
    if (problemas.length > 0) {
      try {
        const v2 = validarDesafiosIA(await pedir("\n\nA VERSÃO ANTERIOR TEVE ESTES PROBLEMAS; escreva de novo corrigindo todos:\n- " + problemas.join("\n- ")));
        if (v2.desafios.length >= 3 && (v.desafios.length < 3 || v2.avisos.length <= v.avisos.length)) v = v2;
      } catch (e) { console.warn("generate-case: revisão dos desafios falhou:", e); }
    }
    if (v.desafios.length < 3) { console.warn("generate-case: desafios do caso descartados:", v.avisos); return null; }
    if (v.avisos.length) console.warn("generate-case: avisos nos desafios do caso:", v.avisos);
    return v.desafios;
  } catch (e) {
    console.warn("generate-case: não foi possível gerar os desafios do caso:", e);
    return null;
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Auth check
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const authClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "",
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: claimsData, error: claimsError } = await authClient.auth.getClaims(authHeader.replace("Bearer ", ""));
    if (claimsError || !claimsData?.claims) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = claimsData.claims.sub as string;

    const { simulator_slug, tool_id } = await req.json();

    let prompt: string;

    if (tool_id) {
      // ─── USER-CREATED SIMULATOR: fetch tool and build prompt from its structure ───
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const supabase = createClient(supabaseUrl, supabaseKey);

      const { data: tool, error: toolError } = await supabase
        .from("tools")
        .select("name, description, formula")
        .eq("id", tool_id)
        .single();

      if (toolError || !tool) {
        return new Response(JSON.stringify({ error: "Ferramenta não encontrada" }), {
          status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const formula = tool.formula as any;
      if (!formula || formula.type !== "simulator") {
        return new Response(JSON.stringify({ error: "Esta ferramenta não é um simulador" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const stepsDescription = (formula.steps || []).map((step: any, i: number) => {
        const panelsDesc = (step.panels || []).map((p: any) => {
          let desc = `  - Painel "${p.title}" (tipo: ${p.type})`;
          if (p.type === "checklist" || p.type === "radio") {
            desc += ` com ${(p.options || []).length} opções`;
          }
          return desc;
        }).join("\n");
        return `Step ${i + 1}: "${step.title}"\n${panelsDesc}`;
      }).join("\n\n");

      prompt = `Gere um caso clínico NOVO e DIFERENTE para o seguinte simulador:
Nome: ${tool.name}
Descrição: ${tool.description || ""}

ESTRUTURA DO SIMULADOR (mantenha EXATAMENTE esta estrutura de steps e panels):
${stepsDescription}

CASO EXEMPLO (use como referência de formato, mas crie conteúdo COMPLETAMENTE DIFERENTE):
${JSON.stringify(formula, null, 2)}

INSTRUÇÕES:
- Mantenha a MESMA estrutura de steps e panels (mesmos títulos, mesmos tipos)
- Mude COMPLETAMENTE: paciente diferente, cenário clínico diferente, opções diferentes (quando faz sentido clínico)
- Para painéis "checklist" e "radio": mantenha opções clinicamente relevantes para o novo cenário e atualize correctAnswers
- Para painéis "info": atualize o conteúdo com os dados do novo paciente
- Para painéis "text": atualize correctText para o novo cenário
- Para painéis "chart": atualize chartConfig.data com valores diferentes mas mantenha a mesma estrutura de series e axes
- Para painéis "numeric_keypad": mantenha keypadConfig mas atualize correctValue para o novo cenário
- Para painéis "indicator": atualize indicatorConfig.displayValues com novos valores
- Para painéis "calculation": mantenha calculationConfig.fields mas atualize correctValue
- Para painéis "explorer": mantenha as mesmas opções (labels) e os mesmos rótulos de outcomes, e atualize baseline e os valores/trend/effect dos outcomes para o novo paciente, com números coerentes entre si (o aluno testa cada opção e compara antes de decidir)
- Para painéis "modelo": mantenha os inputs (name, label, unidade, min, max) e a estrutura, mas reescreva as constantes dentro das fórmulas (expr, bom, ruim, series.lines), os valores default e as refLines para o novo cenário, conferindo que as fórmulas continuam válidas (só aritmética, comparações, ternário e as funções min, max, round, ceil, floor, abs, sqrt, pow, log, log10, exp, clamp) e que os resultados contam a história do novo caso
- Para painéis "radio" com a decisão: 4 alternativas de comprimento parecido, a correta NÃO pode ser a mais longa nem a primeira, sem absolutos (sempre/nunca), todas aceitando o mesmo fato observado
- Atualize o feedback de cada step para o novo cenário
- Mantenha patient_summary atualizado
- O caso deve ter title, difficulty, patient_summary e steps

Retorne APENAS o JSON puro com: title, difficulty, patient_summary, steps (mesma estrutura).`;

    } else if (simulator_slug && SIMULATOR_PROMPTS[simulator_slug]) {
      prompt = SIMULATOR_PROMPTS[simulator_slug];
    } else {
      return new Response(JSON.stringify({ error: `Simulador '${simulator_slug || tool_id}' não encontrado` }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const difficulties = ["Fácil", "Médio", "Difícil"];
    const randomDifficulty = difficulties[Math.floor(Math.random() * difficulties.length)];
    const randomSeed = Math.floor(Math.random() * 100000);

    // Simuladores de motor com casos resolvíveis: a etapa é sorteada em código e o caso só é aceito se passar na
    // validação do motor (até 3 tentativas, devolvendo os erros à IA), para o aluno nunca receber um desafio impossível.
    const etapaSorteada = simulator_slug === "cadeia-suprimentos" ? ETAPAS_CADEIA[Math.floor(Math.random() * ETAPAS_CADEIA.length)] : undefined;
    const maxTentativas = etapaSorteada ? 3 : 1;
    let feedbackValidacao = "";
    let result: any;

    for (let tentativa = 1; tentativa <= maxTentativas; tentativa++) {
      const { data } = await callAI({ userId, promptType: "case-generate",
        messages: [
          { role: "system", content: "Você é um especialista em farmácia clínica e medicina. Gere casos clínicos realistas e educacionais. CADA caso deve ser ÚNICO e DIFERENTE dos anteriores. Use nomes de pacientes brasileiros variados, idades diferentes, cenários clínicos distintos. REGRAS DE QUALIDADE: (1) o texto do cenário apresenta achados e valores, NUNCA o diagnóstico nem a conduta; (2) todo número do texto deve ser idêntico ao dos campos estruturados; (3) valores laboratoriais plausíveis e coerentes com a fisiopatologia; (4) quando o prompt listar fármacos/condutas do simulador, use SOMENTE esses nomes, exatamente como escritos; (5) referências reais e verificáveis (autor, periódico, ano), nunca inventadas; (6) em perguntas de múltipla escolha, 4 opções de comprimento parecido, sem absolutos (sempre/nunca/apenas) e sem que a correta se destaque pelo tamanho. (7) COERÊNCIA: perfil de resistência/antibiograma, exames, doses e a conduta esperada têm de concordar entre si e com a fisiopatologia (agente resistente não pode ser a conduta correta; dado que contradiz a conduta esperada deve ser corrigido); (8) todo caso deve permitir que o aluno teste condutas diferentes no simulador e veja a diferença nos números, com ao menos uma conduta que melhora um número 'bonito' sem tratar a causa; (9) distratores com um erro definido cada (leitura parcial, mecanismo errado, limiar errado, conduta que ignora o contexto), nunca 'todas/nenhuma das anteriores'. Retorne APENAS um JSON válido, sem markdown, sem blocos de código." },
          { role: "user", content: `${prompt}${etapaSorteada ? `\n\nETAPA OBRIGATÓRIA DESTE CASO: "${etapaSorteada}".` : ""}${feedbackValidacao}\n\nIMPORTANTE: A dificuldade deste caso DEVE ser "${randomDifficulty}". Gere um caso COMPLETAMENTE DIFERENTE e ALEATÓRIO. Seed de aleatoriedade: ${randomSeed}.\n\nRETORNE APENAS O JSON PURO, sem \`\`\`json\`\`\` ou qualquer formatação.` },
        ],
        temperature: 1.2,
        model: "google/gemini-3-flash-preview",
      });
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error("IA não retornou conteúdo");

      let jsonStr = content.trim();
      if (jsonStr.startsWith("```")) {
        jsonStr = jsonStr.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
      }

      try {
        result = JSON.parse(jsonStr);
      } catch (parseErr) {
        if (tentativa === maxTentativas) throw parseErr;
        feedbackValidacao = "\n\nA resposta anterior não era um JSON válido. Retorne SOMENTE o objeto JSON.";
        continue;
      }
      if (!etapaSorteada) break;
      const v = validateCadeiaCase(result, etapaSorteada);
      if (v.ok) break;
      console.warn("generate-case cadeia-suprimentos: tentativa", tentativa, "reprovada:", v.errors);
      if (tentativa === maxTentativas) throw new Error("Não foi possível gerar um caso resolvível desta vez. Tente novamente. (" + v.errors.slice(0, 2).join("; ") + ")");
      feedbackValidacao = "\n\nA versão anterior foi REPROVADA na validação do simulador. Corrija estes problemas e mantenha o restante: " + v.errors.join(" | ");
    }
    const { title, difficulty, ...caseFields } = result;

    // Qualidade determinística (a IA tende a pôr a correta primeiro/mais longa): embaralha alternativas e valida painéis.
    const cf = caseFields as Record<string, any>;
    if (Array.isArray(cf.steps)) {
      let q = sanitizeAndLintSteps(cf.steps);
      // Revisão automática (uma vez): se as alternativas violam o padrão (correta mais longa, absolutos, "todas as
      // anteriores", marca própria da correta), a IA recebe a lista e devolve o caso corrigido; fica a versão com menos avisos.
      const problemas = avisosDeAlternativas(q.warnings);
      if (problemas.length > 0) {
        try {
          const { data } = await callAI({ userId, promptType: "case-generate",
            messages: [
              { role: "system", content: "Você revisa casos de simuladores educacionais de saúde. Corrija SOMENTE os problemas listados nas alternativas e títulos de decisão, preservando estrutura, dados clínicos e números do caso. Retorne APENAS o JSON puro do caso completo (title, difficulty e demais campos), sem markdown." },
              { role: "user", content: "CASO:\n" + JSON.stringify(result) + "\n\nPROBLEMAS A CORRIGIR (alternativas com comprimento parecido, sem absolutos, sem 'todas/nenhuma das anteriores', todas citando o mesmo tipo de dado, cada distrator com um erro diferente):\n- " + problemas.join("\n- ") },
            ],
            temperature: 0.4,
            model: "google/gemini-3-flash-preview",
          });
          let rv = (data.choices?.[0]?.message?.content || "").trim().replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
          const revisado = JSON.parse(rv);
          if (Array.isArray(revisado?.steps) && revisado.steps.length === cf.steps.length) {
            const q2 = sanitizeAndLintSteps(revisado.steps);
            if (avisosDeAlternativas(q2.warnings).length < problemas.length) {
              q = q2;
              const { title: _t, difficulty: _d, ...resto } = revisado;
              Object.assign(cf, resto);
            }
          }
        } catch (revErr) {
          console.warn("generate-case: revisão automática falhou, mantendo a primeira versão:", revErr);
        }
      }
      cf.steps = q.steps;
      if (q.warnings.length) console.warn("generate-case quality warnings:", q.warnings);
    }
    if (simulator_slug && !tool_id && SLUGS_COM_DESAFIOS_POR_CASO.has(simulator_slug)) {
      const desafios = await gerarDesafiosDoCaso(userId, simulator_slug, { title, difficulty, ...cf });
      if (desafios) cf.challenges = desafios;
    }
    if (Array.isArray(cf.perguntasLegais)) cf.perguntasLegais = shuffleIndexedQuestions(cf.perguntasLegais);

    console.log("Generated case fields:", Object.keys(caseFields));

    return new Response(JSON.stringify({ 
      case: { 
        title: title || "Caso Clínico Gerado por IA", 
        difficulty: difficulty || "Médio", 
        case_data: caseFields 
      } 
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("generate-case error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Erro desconhecido" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
