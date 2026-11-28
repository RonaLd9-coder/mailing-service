import { useEffect, useState } from 'react';
import { Button, Card, Group, Loader, NumberInput, SimpleGrid, Stack, Text } from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSettings, updateSettings } from '../api/admin';
import { PageHeader } from '../components/common/PageHeader';
import { notifications } from '@mantine/notifications';
const FIELDS:Array<{key:string;label:string;description:string;min?:number;max?:number;step?:number}>=[
{key:'validationExpiryHours',label:'Expiration des validations (heures)',description:'Durée maximale avant expiration d’une demande.'},
{key:'autoBanThreshold',label:'Seuil de rejets avant bannissement',description:'Nombre de messages rejetés dans la fenêtre.'},
{key:'autoBanWindowHours',label:'Fenêtre du bannissement automatique (heures)',description:'Période de calcul des rejets.'},
{key:'autoBanDurationHours',label:'Durée du bannissement automatique (heures)',description:'Durée du ban automatique.'},
{key:'studentMaxRecipients',label:'Destinataires individuels maximum (élève)',description:'Limite appliquée aux élèves.'},
{key:'filterMaxLinks',label:'Liens maximum',description:'Nombre de liens tolérés par le filtre.'},
{key:'filterUppercaseRatio',label:'Ratio de majuscules',description:'Seuil entre 0 et 1.',min:0,max:1,step:0.05},
{key:'filterDuplicateWindowMinutes',label:'Fenêtre anti-doublon (minutes)',description:'Durée de détection des messages répétés.'},
{key:'globalEmailCap',label:'Plafond global de destinataires / jour',description:'Protection du compte SMTP technique.'},
{key:'quotaTimezoneOffsetMinutes',label:'Décalage horaire UTC (minutes)',description:'UTC+3 correspond à 180 minutes.',min:-720,max:840},
];
export function SettingsPage(){const client=useQueryClient();const q=useQuery({queryKey:['admin','settings'],queryFn:getSettings});const [values,setValues]=useState<Record<string,number>>({});useEffect(()=>{if(q.data?.settings){const next:Record<string,number>={};for(const f of FIELDS){const v=q.data.settings[f.key];if(typeof v==='number')next[f.key]=v;}setValues(next);}},[q.data]);const mutation=useMutation({mutationFn:updateSettings,onSuccess:()=>{void client.invalidateQueries({queryKey:['admin','settings']});notifications.show({title:'Paramètres enregistrés',message:'Les paramètres ont été mis à jour.',color:'green'});},onError:()=>notifications.show({title:'Erreur',message:'Impossible d’enregistrer les paramètres.',color:'red'})});return <Stack gap="lg"><PageHeader title="Paramètres système" description="Réglez les règles globales du service. Les changements sont journalisés."/>{q.isPending?<Loader/>:q.isError?<Text c="red">Impossible de charger les paramètres.</Text>:<Card withBorder><Stack><SimpleGrid cols={{base:1,sm:2}}>{FIELDS.map(f=><NumberInput key={f.key} label={f.label} description={f.description} min={f.min??0} max={f.max??1000000} step={f.step??1} value={values[f.key]??0} onChange={v=>setValues(old=>({...old,[f.key]:typeof v==='number'?v:0}))}/>)}</SimpleGrid><Group justify="flex-end"><Button loading={mutation.isPending} onClick={()=>mutation.mutate(values)}>Enregistrer les paramètres</Button></Group></Stack></Card>}</Stack>;}
